import { useCallback, useEffect, useRef, useState } from "react";
import { sb, rpc, tell, icon, type Conv, type Me, type Person, type Friend } from "./api";
import { Chat } from "./Chat";
import { Settings } from "./Settings";
import { Devices } from "./Devices";
import { useCall } from "./Call";
import { Icon } from "./Icon";
import { Banners } from "./Banners";
import { beep, disablePush, isDesktopApp, showWindow } from "./device";
import { useBack } from "./mobile";
import { NewsPage, NewsRow, useNews } from "./News";
import { VersionTag } from "./Version";
import { MsgMenu, type Action } from "./MsgMenu";
import { Avatar, avatars } from "./Avatar";
import { Contacts, relation, type Found } from "./Contacts";

export const title = (c: Conv, me: string) => c.type === "CLOUD" ? "My Cloud" : c.type === "DIRECT" ? c.members?.find((m) => m.id !== me)?.name ?? "Tài khoản đã khoá" : c.title!;

export function Home({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [panel, setPanel] = useState<"" | "new" | "settings" | "devices" | "news">("");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0); // tăng mỗi khi dữ liệu trên máy chủ thay đổi
  const call = useCall(me, people);
  const [profile, setProfile] = useState<{ id: string; name: string; state: Found["state"] } | null>(null);
  const relate = (id: string): Found["state"] => friends.find((f) => f.id === id)?.state ?? "none";
  // đang hoạt động: máy của họ vừa báo trong 2 phút rưỡi gần đây
  const online = new Set(people.filter((p) => p.last_seen && Date.now() - Date.parse(p.last_seen) < 150_000).map((p) => p.id));
  const showProfile = (id: string, name: string) => setProfile({ id, name, state: relate(id) });
  async function find(username: string) {
    const f = await rpc<Found | null>("friend_find", { username });
    if (!f) throw new Error("Không tìm thấy tài khoản này");
    if (f.avatar) avatars.set(f.id, f.avatar);
    setProfile({ id: f.id, name: `${f.name} (@${f.username})`, state: f.state });
  }
  const changed = () => setTick((n) => n + 1);
  useEffect(() => { (window as any).familyDesktop?.onOpen?.((id: number) => { if (id) { setOpen(id); setPanel(""); } }); }, []);

  const logout = useCallback(() => { void disablePush().catch(() => {}).then(() => sb.auth.signOut()).finally(onLogout); }, [onLogout]);
  const reload = useCallback(async () => {
    try {
      const mine = await sb.from("profiles").select("status").eq("id", me.id).maybeSingle();
      if (mine.data && mine.data.status !== "ACTIVE") return logout();
      let [c, p, f] = await Promise.all([rpc<Conv[]>("list_conversations"),
        sb.from("profiles").select("id,username,display_name,avatar,last_seen").eq("status", "ACTIVE").order("display_name"), rpc<Friend[]>("friend_list")]);
      if (!c.some((x) => x.type === "CLOUD")) { await rpc("my_cloud"); c = await rpc<Conv[]>("list_conversations"); }
      for (const x of (p.data ?? []) as Person[]) if (x.avatar) avatars.set(x.id, x.avatar);
      setConvs(c); setPeople((p.data ?? []) as Person[]); setFriends(f);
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
    let timer = 0;
    const db = sb.channel("db");
    for (const table of ["messages", "members", "friends"]) db.on("postgres_changes", { event: "*", schema: "public", table }, changed);
    db.subscribe((s) => { setLive(s === "SUBSCRIBED"); if (s === "SUBSCRIBED") changed(); });
    const alive = () => { if (document.visibilityState === "visible") void rpc("ping").catch(() => {}); };
    alive(); const beat = window.setInterval(alive, 60_000);
    const poll = window.setInterval(changed, 60_000); // dự phòng khi realtime bị ngắt
    const visible = () => document.visibilityState === "visible" && changed();
    document.addEventListener("visibilitychange", visible);
    return () => { clearTimeout(timer); clearInterval(poll); clearInterval(beat); document.removeEventListener("visibilitychange", visible);
      void sb.removeChannel(db); };
  }, [me.id]);

  const conv = convs.find((c) => c.id === open);
  const news = useNews();
  // chưa đọc thì nằm trên cùng, đọc rồi xuống cuối danh sách
  const newsRow = "thông báo familychat".includes(search.trim().toLowerCase()) &&
    <NewsRow unread={news.unread} on={panel === "news"} open={() => { setOpen(null); setPanel("news"); news.markRead(); }} />;
  const app = useRef<HTMLDivElement>(null);
  useBack(app, !!(conv || panel), () => { setOpen(null); setPanel(""); });
  const contacts = people.filter((p) => friends.some((f) => f.id === p.id && f.state === "friend"));
  const invites = friends.filter((f) => f.state === "received").length;
  const answer = (target: string, accept: boolean) => () => void rpc("friend_answer", { target, accept }).then(changed).catch(tell);
  function profileActions(p: { id: string; name: string; state: Found["state"] }): Action[] {
    const talk: Action[] = [
      { label: "💬 Nhắn tin", run: () => void start({ kind: "DIRECT", member_ids: [p.id] }) },
      { label: "📞 Gọi thoại", run: () => void callPerson(p.id, false, p.name) },
      { label: "🎥 Gọi video", run: () => void callPerson(p.id, true, p.name) }];
    if (p.id === me.id) return [];
    if (p.state === "friend") return [...talk, { label: "Huỷ kết bạn", danger: true, run: () => confirm("Huỷ kết bạn?") && answer(p.id, false)() }];
    if (p.state === "received") return [{ label: "✅ Đồng ý kết bạn", run: answer(p.id, true) }, { label: "Từ chối", run: answer(p.id, false) }];
    if (p.state === "sent") return [{ label: "Thu hồi lời mời", run: answer(p.id, false) }];
    return [{ label: "➕ Gửi lời mời kết bạn", run: () => void rpc("friend_request", { target: p.id }).then(() => { changed(); alert("Đã gửi lời mời kết bạn"); }).catch(tell) }];
  }

  async function start(args: { kind: string; title?: string; member_ids: string[] }) {
    try { const id = await rpc<number>("create_conversation", { title: null, ...args }); await reload(); setOpen(id); setPanel(""); } catch (e) { tell(e); }
  }

  async function join(code: string) {
    const id = await rpc<number>("group_join", { code }); await reload(); setOpen(id); setPanel("");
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
  // mục đang chọn trên thanh menu: chỉ một mục được làm nổi
  const tab = panel === "new" || panel === "settings" || panel === "devices" ? panel : !panel && open !== null && open === cloudId ? "cloud" : "chat";
  const shown = convs.filter((c) => title(c, me.id).toLowerCase().includes(search.trim().toLowerCase()));

  return <div ref={app} className={"app" + (conv || panel ? " detail" : "") + (tab !== "chat" ? " tab" : "")}>
    <div className="rail">
      <button className="me-btn" title="Trang cá nhân" aria-label="Trang cá nhân" onClick={() => { setPanel("settings"); setOpen(null); }}><Avatar id={me.id} label={me.display_name} className="me" /></button>
      <button className={tab === "chat" ? "on" : ""} onClick={() => { setPanel(""); setOpen(null); }} aria-label="Tin nhắn"><Icon name="chat" size={30} /><small>Tin nhắn</small>{unread + news.unread > 0 && <em>{unread + news.unread}</em>}</button>
      <button className={tab === "new" ? "on" : ""} onClick={() => { setPanel("new"); setOpen(null); }} aria-label="Danh bạ"><Icon name="people" size={30} /><small>Danh bạ</small>{invites > 0 && <em>{invites}</em>}</button>
      <button className={tab === "cloud" ? "on" : ""} onClick={() => { if (cloudId) { setOpen(cloudId); setPanel(""); } }} aria-label="My Cloud"><Icon name="cloud" size={30} /><small>My Cloud</small></button>
      <button className={tab === "devices" ? "on" : ""} onClick={() => { setPanel("devices"); setOpen(null); }} aria-label="Máy tính"><Icon name="monitor" size={30} /><small>Máy tính</small></button>
      <button className={"last" + (tab === "settings" ? " on" : "")} onClick={() => { setPanel("settings"); setOpen(null); }} aria-label="Cài đặt"><Icon name="settings" size={30} /><small>Cài đặt</small><VersionTag /></button>
    </div>
    <aside>
      <div className="search"><div className="grow"><b>{me.display_name}</b><small>{live ? `@${me.username}` : "Đang kết nối…"}</small></div>
        <button className="head-btn" onClick={() => setPanel("new")} aria-label="Trò chuyện mới"><Icon name="plus" /></button>
        <input type="search" placeholder="Tìm kiếm" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Banners notify />
      <nav>{news.unread > 0 && newsRow}{shown.map((c) => <button key={c.id} className={c.id === open ? "row on" : "row"} onClick={() => { setOpen(c.id); setPanel(""); }}>
        <span className="av">{c.type === "DIRECT" ? <Avatar id={c.members?.find((m) => m.id !== me.id)?.id} label={title(c, me.id)} />
            : <Avatar src={c.avatar} label={c.type === "CLOUD" ? "☁️" : "👥"} />}
          {c.type === "DIRECT" && c.members?.some((m) => m.id !== me.id && online.has(m.id)) && <i />}</span>
        <span className="grow"><span className="name">{title(c, me.id)}</span><span className="preview">{c.preview ?? (c.type === "CLOUD" ? "Lưu ghi chú, ảnh, tệp của riêng bạn" : "Chưa có tin nhắn")}</span></span>
        <span className="meta"><time>{when(c.last_at)}</time>{c.unread > 0 && <em>{c.unread}</em>}</span></button>)}{news.unread === 0 && newsRow}</nav>
    </aside>
    <section className="main">
      {panel === "settings" ? <Settings me={me} back={() => setPanel("")} onLogout={logout} />
      : panel === "devices" ? <Devices me={me} groups={convs.filter((c) => c.type === "GROUP")} back={() => setPanel("")} />
      : panel === "news" ? <NewsPage back={() => setPanel("")} />
      : panel === "new" ? <Contacts friends={friends} start={start} person={showProfile} find={find} changed={changed} join={join} back={() => setPanel("")} />
      : conv ? <Chat key={conv.id} me={me} conv={conv} tick={tick} online={online} back={() => setOpen(null)} person={showProfile} find={find} contacts={contacts} call={(peer, video, name) => void callPerson(peer, video, name)}
          changed={reload} />
      : <p className="empty">Chọn một cuộc trò chuyện</p>}
    </section>
    {call.view}
    {profile && <MsgMenu heading={`${profile.name} · ${relation[profile.state]}${online.has(profile.id) ? " · 🟢" : ""}`} close={() => setProfile(null)} actions={profileActions(profile)} />}
  </div>;
}
