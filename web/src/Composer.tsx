import { useRef, useState } from "react";
import { Icon } from "./Icon";
import { ask } from "./ask";
import { preview } from "./shot";
import { Avatar } from "./Avatar";
import type { Person } from "./api";

const EMOJI = "😀 😁 😂 🤣 😊 😍 🥰 😘 😎 🤔 😴 😢 😭 😡 😱 🥳 😅 😉 🙄 🤗 👍 👎 👌 🙏 👏 💪 🤝 👋 ❤️ 💔 🔥 🎉 🎂 🎁 🌹 ☕ 🍚 🍜 🏠 🚗 ⏰ ✅".split(" ");
const STICKERS = "🥰 😂 😭 😡 🥳 😴 🤗 🙏 👍 ❤️ 🎉 🎂 🌹 🍚 🏠 👨‍👩‍👧‍👦".split(" ");
const QUICK = ["Con đang trên đường về", "Đến nơi rồi nhé", "Ăn cơm thôi!", "Gọi lại cho mình nhé", "Đang bận, lát nhắn sau", "Ok 👌"];
const KEY = "fc-quick";
const saved = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY)!) ?? QUICK; } catch { return QUICK; } };
const canShot = !!navigator.mediaDevices?.getDisplayMedia;
type Panel = "" | "emoji" | "sticker" | "card" | "quick" | "more";

export function Composer({ to, contacts, text, setText, busy, onSend, onQuick, onFiles, onTyping }: {
  to: string; contacts: Person[];
  text: string; setText: (v: string) => void; busy: boolean; onSend: () => void; onQuick: (body: string) => void;
  onFiles: (files: File[]) => void; onTyping: () => void }) {
  const [panel, setPanel] = useState<Panel>("");
  const [recording, setRecording] = useState(false);
  const [quick, setQuick] = useState(saved);
  const recorder = useRef<MediaRecorder | null>(null);

  const toggle = (p: Panel) => () => setPanel(panel === p ? "" : p);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; setPanel(""); };
  const keep = (list: string[]) => { setQuick(list); try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* chỉ nhớ đến khi đóng */ } };
  const send = (body: string) => { onQuick(body); setPanel(""); };

  async function screenshot() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement("video");
      video.srcObject = stream; video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 300));
      const c = document.createElement("canvas");
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d")!.drawImage(video, 0, 0);
      stream.getTracks().forEach((t) => t.stop());
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (blob && await preview(blob)) onFiles([new File([blob], "anh-chup-man-hinh.png", { type: "image/png" })]);
    } catch (e) {
      if ((e as Error).name !== "AbortError") alert("Không chụp được màn hình. Hãy cho phép chia sẻ màn hình (bản Windows cần cập nhật bản mới nhất).");
    }
  }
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
        send(`📍 Vị trí của tôi: https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`),
      () => alert("Không lấy được vị trí. Hãy cho phép quyền định vị."));
  }
  const tool = (label: string, icon: string, run: () => void, on = false) =>
    <button title={label} aria-label={label} className={on ? "on" : ""} onClick={run}><Icon name={icon as never} /></button>;

  return <div className="composer" data-busy={busy || recording || undefined}>
    <div className="tools-bar">
      {tool("Nhãn dán", "sticker", toggle("sticker"), panel === "sticker")}
      <label title="Gửi ảnh hoặc video" aria-label="Gửi ảnh hoặc video"><Icon name="image" /><input type="file" accept="image/*,video/*" multiple hidden onChange={pick} /></label>
      <label title="Đính kèm tệp" aria-label="Đính kèm tệp"><Icon name="clip" /><input type="file" multiple hidden onChange={pick} /></label>
      {tool("Gửi danh thiếp", "card", toggle("card"), panel === "card")}
      {canShot && tool("Chụp màn hình", "crop", () => void screenshot())}
      {tool("Tin nhắn nhanh", "bolt", toggle("quick"), panel === "quick")}
      {tool("Thêm", "more", toggle("more"), panel === "more")}
      {recording && <button className="rec" aria-label="Dừng và gửi ghi âm" onClick={record}><Icon name="stop" /></button>}
      {recording && <span className="rec-note">Đang ghi âm… bấm ■ để gửi</span>}
    </div>
    {(panel === "emoji" || panel === "sticker") && <div className={"picker " + panel}>{(panel === "emoji" ? EMOJI : STICKERS).map((e) =>
      <button key={e} onClick={() => { if (panel === "emoji") setText(text + e); else send(e); }}>{e}</button>)}</div>}
    {panel === "more" && <div className="picker list">
      <label className="pill">📷 Chụp ảnh<input type="file" accept="image/*" capture="environment" hidden onChange={pick} /></label>
      <button onClick={() => { setPanel(""); void record(); }}>🎙️ Ghi âm</button>
      <button onClick={location}>📍 Gửi vị trí</button></div>}
    {panel === "card" && <div className="picker list">
      {!contacts.length && <span>Chưa có ai trong danh bạ.</span>}
      {contacts.map((p) => <button key={p.id} onClick={() => send(`📇 Danh thiếp: ${p.display_name} (@${p.username})`)}><Avatar id={p.id} label={p.display_name} className="small" /> {p.display_name}</button>)}</div>}
    {panel === "quick" && <div className="picker list">
      {quick.map((q) => <span className="quick" key={q}><button onClick={() => send(q)}>{q}</button>
        <button aria-label={`Xoá mẫu ${q}`} onClick={() => keep(quick.filter((x) => x !== q))}>✕</button></span>)}
      <button onClick={() => void ask("Tin nhắn mẫu mới").then((v) => { const t = v?.trim().slice(0, 200); if (t && !quick.includes(t)) keep([...quick, t]); })}>➕ Thêm mẫu</button></div>}
    <div className="input-row">
      <textarea rows={1} value={text} placeholder={`Nhập tin nhắn tới ${to}`} maxLength={4000}
        onChange={(e) => { setText(e.target.value); onTyping(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); onSend(); } }} />
      <button className="smile" title="Biểu tượng cảm xúc" aria-label="Biểu tượng cảm xúc" onClick={toggle("emoji")}><Icon name="smile" /></button>
      {text.trim() ? <button className="send" aria-label="Gửi" disabled={busy} onClick={onSend}><Icon name="send" /></button>
        : <button className="like" aria-label="Gửi like" disabled={busy} onClick={() => onQuick("👍")}>👍</button>}
    </div>
  </div>;
}
