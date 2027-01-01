import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { sb, rpc, messages, newId, tell, type Conv, type Me, type Msg, type Person } from "./api";
import { title } from "./Home";
import { Composer } from "./Composer";
import { Icon } from "./Icon";
import { ask } from "./ask";
import { MsgMenu, type Action } from "./MsgMenu";
import { isDesktopApp } from "./device";
import { GroupPanel } from "./GroupPanel";
import { Avatar } from "./Avatar";

// biến đường link thành liên kết bấm được
const linkify = (text: string) => text.split(/(https?:\/\/[^\s]+)/g).map((p, i) => i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a> : p);
const isSticker = (body: string) => body.length <= 16 && /^(\p{Extended_Pictographic}|\u200d|\ufe0f)+$/u.test(body);
const size = (n: number) => n < 1048576 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const merge = (a: Msg[], b: Msg[]) => [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id);

const colors = ["#0a58ca", "#b4235a", "#0f766e", "#9a3412", "#6d28d9", "#166534", "#a21caf", "#b91c1c"];
const nameColor = (id: string) => colors[[...id].reduce((n, x) => n + x.charCodeAt(0), 0) % colors.length];

const REACTS = ["❤️", "👍", "😂", "😮", "😢", "😡"];
const CARD = /^📇 Danh thiếp: (.{1,50}) \(@([a-z0-9._-]{3,30})\)$/;
const short = (m: Msg) => m.deleted_at ? "Tin nhắn đã thu hồi" : m.body?.slice(0, 100) ?? `📎 ${m.files[0]?.name ?? "Tệp đính kèm"}`;

export function Chat({ me, conv, tick, online, back, call, person, find, contacts, changed }: { me: Me; conv: Conv; tick: number; online: Set<string>; back: () => void;
  person: (id: string, name: string) => void; find: (username: string) => Promise<void>; contacts: Person[]; changed: () => void;
  call: (peer: string, video: boolean, name: string) => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [more, setMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [callKind, setCallKind] = useState<"" | "voice" | "video">("");
  const [menu, setMenu] = useState<Msg | null>(null);
  const [reply, setReply] = useState<Msg | null>(null);
  const [quotes, setQuotes] = useState<Record<number, Msg>>({});
  const cloud = conv.type === "CLOUD";
  const [info, setInfo] = useState(false), [failed, setFailed] = useState(""), [typing, setTyping] = useState("");
  const room = useRef<RealtimeChannel | null>(null);
  const isGroup = conv.type === "GROUP";
  const box = useRef<HTMLDivElement>(null), stick = useRef(true), lastTyped = useRef(0), pendingId = useRef(newId());

  const load = () => messages(conv.id).then((r) => {
    // giữ phần tin cũ đã tải, thay phần mới nhất
    setMsgs((all) => all.length && r.length && all[all.length - 1].id >= r[0].id ? merge(all, r) : r);
    setMore((x) => x || r.length === 30); setFailed("");
  }).catch((e: Error) => setFailed(e.message));
  useEffect(() => { void load(); }, [conv.id, tick]);

  // tin được trả lời nằm ngoài phần đã tải thì lấy riêng
  useEffect(() => {
    const missing = msgs.flatMap((m) => m.reply_to && !quotes[m.reply_to] && !msgs.some((x) => x.id === m.reply_to) ? [m.reply_to] : []);
    if (missing.length) void sb.from("messages").select("*, sender:profiles!messages_sender_id_fkey(display_name), files(*)").in("id", missing)
      .then((r) => r.data?.length && setQuotes((q) => ({ ...q, ...Object.fromEntries((r.data as Msg[]).map((m) => [m.id, m])) })));
  }, [msgs]);
  const quoted = (id: number) => msgs.find((x) => x.id === id) ?? quotes[id];
  function react(m: Msg, emoji: string) {
    void rpc("react", { message_id: m.id, emoji }).then(() => {
      setMsgs((all) => all.map((x) => {
        if (x.id !== m.id) return x;
        const had = x.reactions.some((r) => r.user_id === me.id && r.emoji === emoji);
        return { ...x, reactions: [...x.reactions.filter((r) => r.user_id !== me.id), ...(had ? [] : [{ user_id: me.id, emoji }])] };
      }));
    }).catch(tell);
  }
  // "đang nhập…": kênh riêng của từng cuộc trò chuyện, chỉ thành viên nghe được
  useEffect(() => {
    if (cloud) return;
    let timer = 0;
    const c = sb.channel(`conv:${conv.id}`, { config: { private: true } });
    c.on("broadcast", { event: "typing" }, ({ payload }) => {
      setTyping(String(payload.name)); clearTimeout(timer); timer = window.setTimeout(() => setTyping(""), 3000);
    }).subscribe();
    room.current = c;
    return () => { clearTimeout(timer); room.current = null; void sb.removeChannel(c); };
  }, [conv.id]);

  useEffect(() => {
    const stay = () => requestAnimationFrame(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; });
    window.visualViewport?.addEventListener("resize", stay);
    return () => window.visualViewport?.removeEventListener("resize", stay);
  }, []);
  const last = msgs[msgs.length - 1]?.id ?? 0;
  useLayoutEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [last]);
  useEffect(() => {
    const read = () => { if (last && document.visibilityState === "visible" && (!isDesktopApp || document.hasFocus())) void rpc("mark_receipt", { conv: conv.id, message_id: last, is_read: true }).catch(() => {}); };
    read(); document.addEventListener("visibilitychange", read); window.addEventListener("focus", read);
    return () => { document.removeEventListener("visibilitychange", read); window.removeEventListener("focus", read); };
  }, [last]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await rpc("send_message", { conv: conv.id, body, client_id: pendingId.current, reply_to: reply?.id }); // gửi lại cùng mã thì không bị nhân đôi
      pendingId.current = newId(); stick.current = true; setText(""); setReply(null); await load();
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
  const hide = (id: number) => rpc("hide_message", { message_id: id }).then(() => { setMsgs((all) => all.filter((x) => x.id !== id)); return load(); }).catch(tell);
  function actions(m: Msg): Action[] {
    const own = m.sender_id === me.id, live = !m.deleted_at, f = m.files[0];
    const list: Action[] = [];
    if (live) list.push({ label: "💬 Trả lời", run: () => setReply(m) });
    if (live && m.body !== null) list.push({ label: "📋 Sao chép", run: () => void navigator.clipboard.writeText(m.body!).catch(tell) });
    if (live && f) list.push({ label: "⬇️ Mở / tải tệp", run: () => void sb.storage.from("files").createSignedUrl(f.path, 600, { download: f.name })
      .then((r) => r.data ? window.location.assign(r.data.signedUrl) : tell(new Error("Tệp đã hết hạn"))) });
    if (live && own && m.body !== null) list.push({ label: "✏️ Chỉnh sửa", run: () => void ask("Sửa tin nhắn", m.body!).then((v) => { if (v?.trim()) void act("edit_message", { message_id: m.id, body: v }); }) });
    if (live && own && !cloud) list.push({ label: "↩️ Thu hồi (với mọi người)", danger: true,
      run: () => confirm("Thu hồi tin nhắn này? Mọi người sẽ không còn xem được.") && void act("delete_message", { message_id: m.id }) });
    list.push(cloud ? { label: "🗑️ Xoá", danger: true, run: () => confirm("Xoá hẳn khỏi My Cloud?") &&
        void (live ? rpc("delete_message", { message_id: m.id }) : Promise.resolve()).then(() => hide(m.id)).catch(tell) }
      : { label: "🗑️ Xoá ở phía tôi", danger: true, run: () => confirm("Xoá tin này trên tài khoản của bạn? Người khác vẫn thấy.") && void hide(m.id) });
    return list;
  }
  // chạm (hoặc bấm chuột phải, giữ lâu) vào tin nhắn để mở bảng thao tác
  const open = (m: Msg) => (e: React.MouseEvent) => {
    if ((e.target as Element).closest("a:not(.photo),video,audio,button") || window.getSelection()?.toString()) return;
    e.preventDefault(); setMenu(m);
  };
  const status = (m: Msg) => {
    const others = conv.members?.filter((x) => x.id !== me.id) ?? [];
    const read = others.filter((x) => x.read >= m.id);
    if (read.length) return conv.type === "DIRECT" ? "Đã xem" : `Đã xem: ${read.map((x) => x.name).join(", ")}`;
    return others.some((x) => x.delivered >= m.id) ? "Đã nhận" : "Đã gửi";
  };
  const mine = [...msgs].reverse().find((m) => m.sender_id === me.id && !m.system)?.id;
  const other = conv.members?.find((m) => m.id !== me.id);

  // gõ chữ không vẽ lại toàn bộ tin nhắn (điện thoại đời cũ bị khựng nếu vẽ lại)
  const list = useMemo(() => msgs.map((m) => {
        if (m.system) return <p key={m.id} className="system">{m.body}</p>;
        const own = m.sender_id === me.id, q = m.reply_to ? quoted(m.reply_to) : undefined, card = !m.deleted_at && m.body?.match(CARD);
        return <div key={m.id} className={own ? "line mine" : "line"}>
          {!own && <button className="me-btn" aria-label={m.sender?.display_name} onClick={() => person(m.sender_id, m.sender?.display_name ?? "Thành viên")}>
            <Avatar id={m.sender_id} label={m.sender?.display_name ?? "?"} className="small" /></button>}
          <div className={own ? "msg mine" : "msg"} onClick={open(m)} onContextMenu={open(m)}>
            {!own && conv.type !== "DIRECT" && <button className="sender" style={{ color: nameColor(m.sender_id) }}
              onClick={() => person(m.sender_id, m.sender?.display_name ?? "Thành viên")}>{m.sender?.display_name}</button>}
            {!m.deleted_at && q && <span className="quote"><b>{q.sender?.display_name}</b>{short(q)}</span>}
            {m.deleted_at ? <i className="recalled">Tin nhắn đã thu hồi</i> : m.files[0] ? <Attachment f={m.files[0]} />
              : card ? <span className="vcard"><b>📇 {card[1]}</b><small>@{card[2]}</small>
                <button onClick={() => void find(card[2]).catch(tell)}>Xem / Kết bạn</button></span>
              : <span className={isSticker(m.body ?? "") ? "sticker" : "text"}>{linkify(m.body ?? "")}</span>}
            <time>{new Date(m.created_at).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
              {m.edited_at && " · đã sửa"}{!cloud && m.id === mine && ` · ${status(m)}`}</time>
            {!m.deleted_at && !cloud && <div className="reacts">
              {REACTS.filter((e) => m.reactions.some((r) => r.emoji === e)).map((e) =>
                <button key={e} className={m.reactions.some((r) => r.user_id === me.id && r.emoji === e) ? "on" : ""} aria-label={`Cảm xúc ${e}`}
                  onClick={() => react(m, e)}>{e} {m.reactions.filter((r) => r.emoji === e).length}</button>)}
              <button className="add" aria-label="Thích" title="Thích (bấm vào tin để chọn cảm xúc khác)" onClick={() => react(m, "👍")}>👍</button></div>}
          </div></div>;
      }), [msgs, quotes, conv, person, find]);

  return <div className="page">
    <div className="bar chat-head"><button className="back" onClick={back} aria-label="Quay lại"><Icon name="back" /></button>
      {conv.type === "DIRECT" ? <Avatar id={other?.id} label={title(conv, me.id)} />
        : isGroup ? <button className="me-btn" title="Thông tin nhóm" aria-label="Thông tin nhóm" onClick={() => setInfo(true)}><Avatar src={conv.avatar} label="👥" /></button>
        : <Avatar label="☁️" />}
      <div className="grow">{conv.type === "DIRECT" ? <button className="peer" onClick={() => conv.members?.filter((x) => x.id !== me.id).forEach((x) => person(x.id, x.name))}>{title(conv, me.id)}</button> : <b>{title(conv, me.id)}</b>}<small>{cloud ? "Chỉ mình bạn thấy · tệp được giữ lâu dài" : typing ? `${typing} đang nhập…`
        : conv.type === "DIRECT" ? (other && online.has(other.id) ? "Đang hoạt động" : "Không hoạt động") : `${conv.members?.length} thành viên`}</small></div>
      {!cloud && (["voice", "video"] as const).map((k) => <button key={k} className="head-btn" aria-label={k === "voice" ? "Gọi thoại" : "Gọi video"} title={k === "voice" ? "Gọi thoại" : "Gọi video"}
        onClick={() => conv.type === "DIRECT" && other ? call(other.id, k === "video", other.name) : setCallKind(callKind === k ? "" : k)}>
        <Icon name={k === "voice" ? "phone" : "video"} /></button>)}
      {isGroup && <button className="head-btn" aria-label="Thông tin nhóm" title="Thông tin nhóm" onClick={() => setInfo(true)}>⋯</button>}
    </div>
    {callKind && <div className="call-pick"><b>{callKind === "video" ? "Gọi video cho ai?" : "Gọi thoại cho ai?"}</b>
      {conv.members?.filter((m) => m.id !== me.id).map((m) =>
        <button key={m.id} onClick={() => { call(m.id, callKind === "video", m.name); setCallKind(""); }}>{m.name}{online.has(m.id) ? " 🟢" : ""}</button>)}
      {(conv.members?.length ?? 0) < 2 && <span>Chưa có thành viên khác để gọi.</span>}</div>}
    <div className="scroll msgs" ref={box} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
      {failed && <p className="system error">Không tải được tin nhắn: {failed} <button className="link" onClick={() => void load()}>Thử lại</button></p>}
      {more && <button className="link" onClick={() => older().catch(tell)}>Xem tin cũ hơn</button>}
      {list}
    </div>
    {menu && <MsgMenu top={!menu.deleted_at && !cloud ? <div className="react-row">{REACTS.map((e) =>
      <button key={e} aria-label={`Thả ${e}`} onClick={() => { setMenu(null); react(menu, e); }}>{e}</button>)}</div> : undefined} heading={menu.deleted_at ? "Tin nhắn đã thu hồi" : menu.body?.slice(0, 80) ?? menu.files[0]?.name ?? ""} actions={actions(menu)} close={() => setMenu(null)} />}
    {info && isGroup && <GroupPanel me={me} conv={conv} contacts={contacts} online={online} person={person} changed={changed} left={back} close={() => setInfo(false)} />}
    {reply && <div className="reply-bar"><span className="quote grow"><b>Trả lời {reply.sender?.display_name}</b>{short(reply)}</span>
      <button aria-label="Bỏ trả lời" onClick={() => setReply(null)}>✕</button></div>}
    <Composer to={title(conv, me.id)} contacts={contacts} text={text} busy={sending} onSend={send} onQuick={quick} onFiles={upload}
      setText={(v) => { setText(v); pendingId.current = newId(); }}
      onTyping={() => { if (Date.now() - lastTyped.current > 2000) { lastTyped.current = Date.now(); void room.current?.send({ type: "broadcast", event: "typing", payload: { name: me.display_name } }); } }} />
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
    {src && /^image\//.test(f.mime) ? <a className="photo" href={src} target="_blank" rel="noreferrer"><img src={src} alt={f.name} loading="lazy" decoding="async" onLoad={(e) => { const b = e.currentTarget.closest(".msgs"); if (b && b.scrollHeight - b.scrollTop - b.clientHeight < e.currentTarget.height + 120) b.scrollTop = b.scrollHeight; }} /></a>
      : src && f.mime.startsWith("video/") ? <video src={src} controls playsInline preload="none" />
      : src && f.mime.startsWith("audio/") ? <audio src={src} controls /> : <span>📄 {f.name}</span>}
    <a href={save}>Tải về · {size(f.size)}</a>
    {new Date(f.expires_at).getFullYear() < 9000 && <small>Máy chủ xoá ngày {new Date(f.expires_at).toLocaleDateString("vi-VN")}</small>}
  </span>;
}
