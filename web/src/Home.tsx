import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { sb, rpc, tell, icon, type Conv, type Me, type Msg, type Person } from "./api";
import { Chat } from "./Chat";
import { Settings } from "./Settings";
import { Devices } from "./Devices";
import { useCall } from "./Call";
import { Icon } from "./Icon";
import { Banners } from "./Banners";
import { beep, disablePush, isDesktopApp, showWindow } from "./device";
import { MsgMenu } from "./MsgMenu";

export const title = (c: Conv, me: string) => c.type === "CLOUD" ? "My Cloud" : c.type === "DIRECT" ? c.members?.find((m) => m.id !== me)?.name ?? "Tài khoản đã khoá" : c.title!;

export function Home({ me, family, onLogout }: { me: Me; family: string; onLogout: () => void }) {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [panel, setPanel] = useState<"" | "new" | "settings" | "devices">("");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0); // tăng mỗi khi dữ liệu trên máy chủ thay đổi
  const [typing, setTyping] = useState<{ conv: number; name: string } | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const call = useCall(me, people);
  const [profile, setProfile] = useState<{ id: string; name: string } | null>(null);
  const showProfile = (id: string, name: string) => setProfile({ id, name });
  useEffect(() => { (window as any).familyDesktop?.onOpen?.((id: number) => { if (id) { setOpen(id); setPanel(""); } }); }, []);

  const logout = useCallback(() => { void disablePush().catch(() => {}).then(() => sb.auth.signOut()).finally(onLogout); }, [onLogout]);
  const reload = useCallback(async () => {
    try {
      const mine = await sb.from("profiles").select("status").eq("id", me.id).maybeSingle();
      if (mine.data && mine.data.status !== "ACTIVE") return logout();
      let [c, p] = await Promise.all([rpc<Conv[]>("list_conversations"),
        sb.from("profiles").select("id,display_name").eq("status", "ACTIVE").order("display_name")]);
      if (!c.some((x) => x.type === "CLOUD")) { await rpc("my_cloud"); c = await rpc<Conv[]>("list_conversations"); }
      setConvs(c); setPeople((p.data ?? []) as Person[]);
      // đánh dấu "đã nhận"
      for (const x of c) if ((x.members?.find((m) => m.id === me.id)?.delivered ?? 0) < x.last_id)
        void rpc("mark_receipt", { conv: x.id, message_id: x.last_id, is_read: false }).catch(() => {});
    } catch { /* mất mạng: thử lại ở lần sau */ }
  }, [me.id, logout]);

  useEffect(() => { void reload(); }, [tick, reload]);
  // số tin chưa đọc trên tiêu đề và biểu tượng ứng dụng, kèm âm báo
  const unread = convs.reduce((n, c) => n + c.unread, 0), before = useRef<Map<number, number> | null>(null);
  useEffect(() => {
    if (!convs.length) return;
    const fresh = before.current ? convs.filter((c) => c.unread > (before.current!.get(c.id) ?? 0)) : [];
    before.current = new Map(convs.map((c) => [c.id, c.unread]));
    if (fresh.length) {
      const c = fresh[0], desktop = (window as any).familyDesktop;
      // bản cài trên máy tính không dùng được thông báo đẩy nên tự hiện bảng báo (kèm tiếng)
      if (isDesktopApp && (!document.hasFocus() || c.id !== open) && desktop?.notify)
        desktop.notify({ title: title(c, me.id), body: c.preview ?? "Tin nhắn mới", conv: c.id });
      else {
        beep();
        if (isDesktopApp && !document.hasFocus()) new Notification("FamilyChat", { body: "Bạn có tin nhắn mới" }).onclick = showWindow;
      }
    }
  }, [convs]);
  useEffect(() => {
    document.title = unread ? `(${unread}) FamilyChat` : "FamilyChat";
    const n = navigator as any;
    void (unread ? n.setAppBadge?.(unread) : n.clearAppBadge?.())?.catch(() => {});
  }, [unread]);
  useEffect(() => {
    let timer = 0, typed = 0;
    const changed = () => { clearTimeout(timer); timer = window.setTimeout(() => setTick((n) => n + 1), 150); };
    const db = sb.channel("db");
    for (const table of ["messages", "members", "profiles"]) db.on("postgres_changes", { event: "*", schema: "public", table }, changed);
    db.subscribe((s) => { setLive(s === "SUBSCRIBED"); if (s === "SUBSCRIBED") changed(); });
    const room = sb.channel("family", { config: { private: true, presence: { key: me.id } } });
    room.on("presence", { event: "sync" }, () => setOnline(new Set(Object.keys(room.presenceState()))))
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        setTyping(payload as { conv: number; name: string }); clearTimeout(typed); typed = window.setTimeout(() => setTyping(null), 3000);
      })
      .subscribe((s) => { if (s === "SUBSCRIBED") void room.track({}); });
    channel.current = room;
    const poll = window.setInterval(changed, 60_000); // dự phòng khi realtime bị ngắt
    const visible = () => document.visibilityState === "visible" && changed();
    document.addEventListener("visibilitychange", visible);
    return () => { clearTimeout(timer); clearInterval(poll); document.removeEventListener("visibilitychange", visible);
      void sb.removeChannel(db); void sb.removeChannel(room); };
  }, [me.id]);

  const conv = convs.find((c) => c.id === open);

  async function start(args: { kind: string; title?: string; member_ids: string[] }) {
    try { const id = await rpc<number>("create_conversation", { title: null, ...args }); await reload(); setOpen(id); setPanel(""); } catch (e) { tell(e); }
  }

  async function callPerson(peer: string, video: boolean, name: string) {
    try {
      const id = await rpc<number>("create_conversation", { kind: "DIRECT", title: null, member_ids: [peer] });
      await reload(); setOpen(id); await call.start(id, peer, video, name);
    } catch (e) { tell(e); }
  }
  const when = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  };
  const cloudId = convs.find((c) => c.type === "CLOUD")?.id;
  const shown = convs.filter((c) => title(c, me.id).toLowerCase().includes(search.trim().toLowerCase()));

  return <div className={"app" + (conv || panel ? " detail" : "")}>
    <div className="rail">
      <span className="avatar me" title={me.display_name}>{me.display_name[0]}</span>
      <button className={panel === "" ? "on" : ""} onClick={() => { setPanel(""); setOpen(null); }} aria-label="Tin nhắn"><Icon name="chat" size={30} /><small>Tin nhắn</small></button>
      <button className={panel === "new" ? "on" : ""} onClick={() => setPanel("new")} aria-label="Danh bạ"><Icon name="people" size={30} /><small>Danh bạ</small></button>
      <button className={open !== null && open === cloudId ? "on" : ""} onClick={() => { if (cloudId) { setOpen(cloudId); setPanel(""); } }} aria-label="My Cloud"><Icon name="cloud" size={30} /><small>My Cloud</small></button>
      <button className={panel === "devices" ? "on" : ""} onClick={() => { setPanel("devices"); setOpen(null); }} aria-label="Máy tính"><Icon name="monitor" size={30} /><small>Máy tính</small></button>
      <button className={"last" + (panel === "settings" ? " on" : "")} onClick={() => { setPanel("settings"); setOpen(null); }} aria-label="Cài đặt"><Icon name="settings" size={30} /><small>Cài đặt</small></button>
    </div>
    <aside>
      <div className="search"><div className="grow"><b>{family}</b><small>{live ? me.display_name : "Đang kết nối…"}</small></div>
        <button className="head-btn" onClick={() => setPanel("new")} aria-label="Trò chuyện mới"><Icon name="plus" /></button>
        <input type="search" placeholder="Tìm kiếm" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Banners notify />
      <nav>{shown.map((c) => <button key={c.id} className={c.id === open ? "row on" : "row"} onClick={() => { setOpen(c.id); setPanel(""); }}>
        <span className="avatar">{c.type === "CLOUD" ? "☁️" : c.type === "DIRECT" ? title(c, me.id)[0] : "👪"}
          {c.type === "DIRECT" && c.members?.some((m) => m.id !== me.id && online.has(m.id)) && <i />}</span>
        <span className="grow"><span className="name">{title(c, me.id)}</span><span className="preview">{c.preview ?? (c.type === "CLOUD" ? "Lưu ghi chú, ảnh, tệp của riêng bạn" : "Chưa có tin nhắn")}</span></span>
        <span className="meta"><time>{when(c.last_at)}</time>{c.unread > 0 && <em>{c.unread}</em>}</span></button>)}</nav>
    </aside>
    <section className="main">
      {panel === "settings" ? <Settings me={me} tick={tick} back={() => setPanel("")} onLogout={logout} />
      : panel === "devices" ? <Devices me={me} back={() => setPanel("")} />
      : panel === "new" ? <NewChat people={people.filter((p) => p.id !== me.id)} start={start} person={showProfile} back={() => setPanel("")} />
      : conv ? <Chat key={conv.id} me={me} conv={conv} tick={tick} online={online} back={() => setOpen(null)} person={showProfile} call={(peer, video, name) => void callPerson(peer, video, name)}
          typing={typing?.conv === conv.id ? typing.name : ""}
          onTyping={() => void channel.current?.send({ type: "broadcast", event: "typing", payload: { conv: conv.id, name: me.display_name } })} />
      : <p className="empty">Chọn một cuộc trò chuyện</p>}
    </section>
    {call.view}
    {profile && <MsgMenu heading={`${profile.name} · ${online.has(profile.id) ? "🟢 Đang hoạt động" : "Ngoại tuyến"} · ✓ Bạn bè (cùng gia đình)`} close={() => setProfile(null)} actions={[
      { label: "💬 Nhắn riêng", run: () => void start({ kind: "DIRECT", member_ids: [profile.id] }) },
      { label: "📞 Gọi thoại", run: () => void callPerson(profile.id, false, profile.name) },
      { label: "🎥 Gọi video", run: () => void callPerson(profile.id, true, profile.name) },
    ]} />}
  </div>;
}

function NewChat({ people, start, back, person }: { person: (id: string, name: string) => void; people: Person[]; start: (a: { kind: string; title?: string; member_ids: string[] }) => void; back: () => void }) {
  const [ids, setIds] = useState<string[]>([]), [name, setName] = useState("");
  return <div className="page"><div className="bar"><button onClick={back}>←</button><b>Trò chuyện mới</b></div>
    <div className="scroll">
      {!people.length && <p>Chưa có thành viên khác. Gửi mã gia đình cho người thân nhé.</p>}
      {people.map((p) => <div className="item" key={p.id}>
        <label className="check"><input type="checkbox" checked={ids.includes(p.id)}
          onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((i) => i !== p.id))} /></label>
        <button className="peer grow" onClick={() => person(p.id, p.display_name)}>{p.display_name}</button>
        <button onClick={() => start({ kind: "DIRECT", member_ids: [p.id] })}>Nhắn riêng</button></div>)}
      {ids.length > 0 && <div className="item"><input placeholder="Tên nhóm" value={name} onChange={(e) => setName(e.target.value)} />
        <button disabled={!name.trim()} onClick={() => start({ kind: "GROUP", title: name, member_ids: ids })}>Tạo nhóm</button></div>}
    </div></div>;
}
