import { useRef, useState } from "react";
import { Icon } from "./Icon";

const EMOJI = "😀 😁 😂 🤣 😊 😍 🥰 😘 😎 🤔 😴 😢 😭 😡 😱 🥳 😅 😉 🙄 🤗 👍 👎 👌 🙏 👏 💪 🤝 👋 ❤️ 💔 🔥 🎉 🎂 🎁 🌹 ☕ 🍚 🍜 🏠 🚗 ⏰ ✅".split(" ");
const STICKERS = "🥰 😂 😭 😡 🥳 😴 🤗 🙏 👍 ❤️ 🎉 🎂 🌹 🍚 🏠 👨‍👩‍👧‍👦".split(" ");

export function Composer({ text, setText, busy, onSend, onQuick, onFiles, onTyping }: {
  text: string; setText: (v: string) => void; busy: boolean; onSend: () => void; onQuick: (body: string) => void;
  onFiles: (files: File[]) => void; onTyping: () => void }) {
  const [panel, setPanel] = useState<"" | "emoji" | "sticker">("");
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; };

  async function record() {
    if (recorder.current) return recorder.current.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream), chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); recorder.current = null; setRecording(false);
        const type = r.mimeType.split(";")[0] || "audio/webm";
        onFiles([new File(chunks, `tin-nhan-thoai.${type.includes("mp4") ? "m4a" : "webm"}`, { type })]);
      };
      recorder.current = r; r.start(); setRecording(true);
      window.setTimeout(() => r.state === "recording" && r.stop(), 180_000); // tối đa 3 phút
    } catch { alert("Hãy cho phép dùng micro để ghi âm"); }
  }
  function location() {
    if (!navigator.geolocation) return alert("Thiết bị không hỗ trợ định vị");
    navigator.geolocation.getCurrentPosition(
      (p) => confirm("Gửi vị trí hiện tại của bạn vào cuộc trò chuyện này?") &&
        onQuick(`📍 Vị trí của tôi: https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`),
      () => alert("Không lấy được vị trí. Hãy cho phép quyền định vị."));
  }

  return <div className="composer">
    <div className="tools-bar">
      <button title="Biểu tượng cảm xúc" aria-label="Biểu tượng cảm xúc" className={panel === "emoji" ? "on" : ""} onClick={() => setPanel(panel === "emoji" ? "" : "emoji")}><Icon name="smile" /></button>
      <button title="Nhãn dán" aria-label="Nhãn dán" className={panel === "sticker" ? "on" : ""} onClick={() => setPanel(panel === "sticker" ? "" : "sticker")}><Icon name="sticker" /></button>
      <label title="Gửi ảnh hoặc video" aria-label="Gửi ảnh hoặc video"><Icon name="image" /><input type="file" accept="image/*,video/*" multiple hidden onChange={pick} /></label>
      <label title="Đính kèm tệp" aria-label="Đính kèm tệp"><Icon name="clip" /><input type="file" multiple hidden onChange={pick} /></label>
      <label title="Chụp ảnh" aria-label="Chụp ảnh"><Icon name="camera" /><input type="file" accept="image/*" capture="environment" hidden onChange={pick} /></label>
      <button title="Ghi âm" aria-label={recording ? "Dừng và gửi ghi âm" : "Ghi âm"} className={recording ? "rec" : ""} onClick={record}><Icon name={recording ? "stop" : "mic"} /></button>
      <button title="Gửi vị trí" aria-label="Gửi vị trí" onClick={location}><Icon name="pin" /></button>
      {recording && <span className="rec-note">Đang ghi âm… bấm ■ để gửi</span>}
    </div>
    {panel && <div className={"picker " + panel}>{(panel === "emoji" ? EMOJI : STICKERS).map((e) =>
      <button key={e} onClick={() => { if (panel === "emoji") setText(text + e); else { onQuick(e); setPanel(""); } }}>{e}</button>)}</div>}
    <div className="input-row">
      <textarea rows={1} value={text} placeholder="Nhập tin nhắn…" maxLength={4000}
        onChange={(e) => { setText(e.target.value); onTyping(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); onSend(); } }} />
      {text.trim() ? <button className="send" aria-label="Gửi" disabled={busy} onClick={onSend}><Icon name="send" /></button>
        : <button className="like" aria-label="Gửi like" disabled={busy} onClick={() => onQuick("👍")}>👍</button>}
    </div>
  </div>;
}
