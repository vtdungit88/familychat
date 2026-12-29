import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { sb, rpc, messages, newId, tell, type Conv, type Me, type Msg } from "./api";
import { title } from "./Home";
import { Composer } from "./Composer";
import { Icon } from "./Icon";

// biến đường link thành liên kết bấm được
const linkify = (text: string) => text.split(/(https?:\/\/[^\s]+)/g).map((p, i) => i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a> : p);
const isSticker = (body: string) => body.length <= 16 && /^(\p{Extended_Pictographic}|\u200d|\ufe0f)+$/u.test(body);
const size = (n: number) => n < 1048576 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const merge = (a: Msg[], b: Msg[]) => [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id);

export function Chat({ me, conv, tick, typing, onTyping, online, back, call }: { me: Me; conv: Conv; tick: number; typing: string;
  onTyping: () => void; online: Set<string>; back: () => void; call: (peer: string, video: boolean, name: string) => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [more, setMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [callKind, setCallKind] = useState<"" | "voice" | "video">("");
  const box = useRef<HTMLDivElement>(null), stick = useRef(true), lastTyped = useRef(0), pendingId = useRef(newId());

  const load = () => messages(conv.id).then((r) => {
    // giữ phần tin cũ đã tải, thay phần mới nhất
    setMsgs((all) => all.length && r.length && all.at(-1)!.id >= r[0].id ? merge(all, r) : r);
    setMore((x) => x || r.length === 30);
  }).catch(() => {});
  useEffect(() => { void load(); }, [conv.id, tick]);

  const last = msgs.at(-1)?.id ?? 0;
  useLayoutEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [last]);
  useEffect(() => {
    const read = () => { if (last && document.visibilityState === "visible") void rpc("mark_receipt", { conv: conv.id, message_id: last, is_read: true }).catch(() => {}); };
    read(); document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [last]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await rpc("send_message", { conv: conv.id, body, client_id: pendingId.current }); // gửi lại cùng mã thì không bị nhân đôi
      pendingId.current = newId(); stick.current = true; setText(""); await load();
    } catch (e) { tell(e); }
    setSending(false);
  }
  async function quick(body: string) {
    try { await rpc("send_message", { conv: conv.id, body, client_id: newId() }); stick.current = true; await load(); } catch (e) { tell(e); }
  }
  async function upload(files: File[]) {
    setSending(true);
    for (const f of files) {
      try {
        if (f.size > 50 * 1048576) throw new Error(`"${f.name}" vượt quá 50 MB`);
        const path = `${conv.id}/${newId()}`;
        const type = /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|ogg|mp4|webm))$/.test(f.type) ? f.type : "application/octet-stream";
        const up = await sb.storage.from("files").upload(path, f, { contentType: type });
        if (up.error) throw new Error(up.error.message);
        await rpc("attach_file", { conv: conv.id, path, name: f.name });
        stick.current = true;
      } catch (e) { tell(e); }
    }
    await load(); setSending(false);
  }
  async function older() {
    stick.current = false;
    const r = await messages(conv.id, msgs[0].id);
    setMore(r.length === 30); setMsgs((m) => merge(r, m));
  }
  const act = (fn: string, args: object) => rpc(fn, args).then(load).catch(tell);
  const status = (m: Msg) => {
    const others = conv.members?.filter((x) => x.id !== me.id) ?? [];
    const read = others.filter((x) => x.read >= m.id);
    if (read.length) return conv.type === "DIRECT" ? "Đã xem" : `Đã xem: ${read.map((x) => x.name).join(", ")}`;
    return others.some((x) => x.delivered >= m.id) ? "Đã nhận" : "Đã gửi";
  };
  const mine = msgs.filter((m) => m.sender_id === me.id && !m.system).at(-1)?.id;
  const other = conv.members?.find((m) => m.id !== me.id);

  return <div className="page">
    <div className="bar chat-head"><button className="back" onClick={back} aria-label="Quay lại"><Icon name="back" /></button>
      <span className="avatar">{conv.type === "DIRECT" ? title(conv, me.id)[0] : "👪"}</span>
      <div className="grow"><b>{title(conv, me.id)}</b><small>{typing ? `${typing} đang nhập…`
        : conv.type === "DIRECT" ? (other && online.has(other.id) ? "Đang hoạt động" : "Không hoạt động") : `${conv.members?.length} thành viên`}</small></div>
      {(["voice", "video"] as const).map((k) => <button key={k} className="head-btn" aria-label={k === "voice" ? "Gọi thoại" : "Gọi video"} title={k === "voice" ? "Gọi thoại" : "Gọi video"}
        onClick={() => conv.type === "DIRECT" && other ? call(other.id, k === "video", other.name) : setCallKind(callKind === k ? "" : k)}>
        <Icon name={k === "voice" ? "phone" : "video"} /></button>)}
      {conv.type === "GROUP" && <button onClick={() => confirm("Rời nhóm này?") && rpc("leave_group", { conv: conv.id }).then(back).catch(tell)}>Rời nhóm</button>}
    </div>
    {callKind && <div className="call-pick"><b>{callKind === "video" ? "Gọi video cho ai?" : "Gọi thoại cho ai?"}</b>
      {conv.members?.filter((m) => m.id !== me.id).map((m) =>
        <button key={m.id} onClick={() => { call(m.id, callKind === "video", m.name); setCallKind(""); }}>{m.name}{online.has(m.id) ? " 🟢" : ""}</button>)}
      {(conv.members?.length ?? 0) < 2 && <span>Chưa có thành viên khác để gọi.</span>}</div>}
    <div className="scroll msgs" ref={box} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
      {more && <button className="link" onClick={() => older().catch(tell)}>Xem tin cũ hơn</button>}
      {msgs.map((m) => m.system ? <p key={m.id} className="system">{m.body}</p> :
        <div key={m.id} className={m.sender_id === me.id ? "msg mine" : "msg"}>
          {m.sender_id !== me.id && conv.type !== "DIRECT" && <small>{m.sender?.display_name}</small>}
          {m.deleted_at ? <i>Tin nhắn đã xoá</i> : m.files[0] ? <Attachment f={m.files[0]} /> : <span className={isSticker(m.body ?? "") ? "sticker" : "text"}>{linkify(m.body ?? "")}</span>}
          <time>{new Date(m.created_at).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
            {m.edited_at && " · đã sửa"}{m.id === mine && ` · ${status(m)}`}</time>
          {m.sender_id === me.id && !m.deleted_at && <span className="tools">
            {m.body !== null && <button onClick={() => { const v = prompt("Sửa tin nhắn", m.body!); if (v?.trim()) void act("edit_message", { message_id: m.id, body: v }); }}>Sửa</button>}
            <button onClick={() => confirm("Xoá tin nhắn này với mọi người?") && act("delete_message", { message_id: m.id })}>Xoá</button></span>}
        </div>)}
    </div>
    <Composer text={text} busy={sending} onSend={send} onQuick={quick} onFiles={upload}
      setText={(v) => { setText(v); pendingId.current = newId(); }}
      onTyping={() => { if (Date.now() - lastTyped.current > 2000) { lastTyped.current = Date.now(); onTyping(); } }} />
  </div>;
}

function Attachment({ f }: { f: Msg["files"][number] }) {
  const expired = !!f.deleted_at || new Date(f.expires_at) <= new Date();
  const [src, setSrc] = useState(""), [save, setSave] = useState("");
  useEffect(() => {
    if (expired) return;
    const bucket = sb.storage.from("files");
    void bucket.createSignedUrl(f.path, 3600).then((r) => setSrc(r.data?.signedUrl ?? ""));
    void bucket.createSignedUrl(f.path, 3600, { download: f.name }).then((r) => setSave(r.data?.signedUrl ?? ""));
  }, [f.path, expired]);
  if (expired) return <i>Tệp "{f.name}" đã hết hạn</i>;
  return <span className="file">
    {src && /^image\//.test(f.mime) ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={f.name} /></a>
      : src && f.mime.startsWith("video/") ? <video src={src} controls playsInline preload="metadata" />
      : src && f.mime.startsWith("audio/") ? <audio src={src} controls /> : <span>📄 {f.name}</span>}
    <a href={save}>Tải về · {size(f.size)}</a>
    <small>Máy chủ xoá ngày {new Date(f.expires_at).toLocaleDateString("vi-VN")}</small>
  </span>;
}
