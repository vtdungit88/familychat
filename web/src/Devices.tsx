import { useEffect, useState, type FormEvent } from "react";
import { rpc, tell, type Conv, type Me } from "./api";
import { ask } from "./ask";
import { desktopDownload, isDesktopApp } from "./device";

type Device = { id: string; name: string; owner: string; mine: boolean; group_id: number | null; group: string | null; control: boolean; locked: boolean; grant_until: string | null; off_at: string | null; allow_from: string | null;
  allow_to: string | null; daily_limit: number | null; has_pin: boolean; state: string | null; online: boolean; last_seen: string | null;
  usage: { day: string; app: string; seconds: number }[]; alerts: { body: string; created_at: string }[] };

const desktop = () => (window as any).familyDesktop;
const dur = (s: number) => s >= 3600 ? `${Math.floor(s / 3600)} giờ ${Math.floor(s % 3600 / 60)} phút` : `${Math.ceil(s / 60)} phút`;
const dayName = (d: string) => d === new Date().toLocaleDateString("sv-SE") ? "Hôm nay" : d.split("-").reverse().slice(0, 2).join("/");

export function Devices({ me, groups, back }: { me: Me; groups: Conv[]; back: () => void }) {
  const [list, setList] = useState<Device[] | null>(null);
  const [here, setHere] = useState<string | null>(null);
  const load = () => rpc<Device[]>("device_list").then(setList).catch(() => {});
  useEffect(() => {
    void load(); void desktop()?.deviceId?.().then(setHere);
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);

  async function enroll() {
    try {
      const name = (await ask("Đặt tên cho máy này", `Máy của ${me.display_name}`))?.trim();
      if (!name || !(await desktop().consent())) return;
      const credentials = await rpc<{ id: string; secret: string }>("device_enroll", { name });
      await desktop().enroll(credentials);
      setHere(credentials.id); await load();
    } catch (e) { tell(e); }
  }

  return <div className="page"><div className="bar"><button onClick={back}>←</button><b>Máy tính</b></div><div className="scroll">
    {isDesktopApp && !desktop()?.consent && <p className="card">Bản cài trên máy này đã cũ. <a href={desktopDownload}>Tải bản mới</a> rồi cài đè để dùng chức năng quản lý.</p>}
    {isDesktopApp && desktop()?.consent && !here && list && <button className="primary" onClick={enroll}>💻 Đưa máy này vào quản lý</button>}
    <small>Chủ nhóm chỉ xem và điều khiển được máy của bạn khi bạn cấp quyền cho nhóm đó.</small>
    {list && !list.length && <div className="card"><b>Chưa có máy nào được quản lý</b>
      <p>Trên máy tính cần quản lý: cài <a href={desktopDownload}>FamilyChat cho Windows</a>, đăng nhập tài khoản của người dùng máy, mở mục <b>Máy tính</b>, bấm “Đưa máy này vào quản lý” rồi chọn nhóm được cấp quyền.</p></div>}
    {list?.map((d) => <Card key={d.id} d={d} groups={groups} admin={d.control} here={d.id === here} reload={load} />)}
  </div></div>;
}

function Card({ d, groups, admin, here, reload }: { d: Device; groups: Conv[]; admin: boolean; here: boolean; reload: () => unknown }) {
  const [edit, setEdit] = useState(false), [sent, setSent] = useState("");
  const days = [...new Set(d.usage.map((u) => u.day))].sort().reverse();
  const [day, setDay] = useState("");
  const shown = day || days[0];
  const apps = d.usage.filter((u) => u.day === shown).sort((a, b) => b.seconds - a.seconds);
  const sum = (x: string) => d.usage.filter((u) => u.day === x).reduce((n, u) => n + u.seconds, 0);
  const granted = d.grant_until && new Date(d.grant_until) > new Date() ? new Date(d.grant_until) : null;

  const control = async (action: string, arg?: string, note = "Đã gửi") => {
    try {
      await rpc("device_control", { device: d.id, action, arg: arg ?? null });
      setSent(d.online ? note : "Máy đang tắt hoặc mất mạng"); setTimeout(() => setSent(""), 6000); await reload();
    } catch (e) { tell(e); }
  };
  // chủ máy cấp hoặc thu hồi quyền quản lý; người quản lý đã đặt mã thì phải nhập mã
  async function share(conv: number | null) {
    const name = groups.find((g) => g.id === conv)?.title;
    if (!confirm(conv ? `Cho chủ nhóm "${name}" xem thời gian dùng, khoá và tắt máy "${d.name}"?` : `Thu hồi quyền quản lý máy "${d.name}"? Mọi khoá và lịch sẽ bị bỏ.`)) return;
    try {
      let result = await rpc<string>("device_share", { device: d.id, conv });
      if (result === "pin") {
        const pin = await ask("Nhập mã mở khoá do người quản lý đặt", "", "password"); if (!pin) return;
        result = await rpc<string>("device_share", { device: d.id, conv, pin });
      }
      if (result === "pin") alert("Mã không đúng");
      if (result === "wait") alert("Nhập sai quá nhiều, thử lại sau 10 phút");
      await reload();
    } catch (e) { tell(e); }
  }
  async function savePolicy(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      if (!v.allow_from !== !v.allow_to) throw new Error("Hãy nhập cả giờ bắt đầu và giờ kết thúc");
      if (v.pin && !/^\d{6,10}$/.test(v.pin)) throw new Error("Mã mở khoá gồm 6 đến 10 chữ số");
      await rpc("device_policy", { device: d.id, off_at: v.off_at || null, allow_from: v.allow_from || null, allow_to: v.allow_to || null,
        daily_limit: v.daily_limit ? Number(v.daily_limit) : null, pin: v.pin || null });
      setEdit(false); setSent("Đã lưu lịch"); await reload();
    } catch (x) { tell(x); }
  }

  return <div className="card device">
    <div className="item"><div className="grow"><b>{d.online ? "🟢" : "⚪"} {d.name}</b>
      <small>{d.owner}{here ? " · máy này" : ""} · {d.online ? (d.state?.startsWith("locked") ? "đang khoá" : "đang dùng")
        : d.last_seen ? `ngoại tuyến từ ${new Date(d.last_seen).toLocaleString("vi-VN")}` : "chưa kết nối"}</small></div></div>
    {d.mine ? <label className="share">Cấp quyền quản lý cho chủ nhóm
      <select value={d.group_id ?? ""} onChange={(e) => void share(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Không cấp (chỉ mình tôi)</option>
        {groups.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
      : <small>Được chia sẻ vào nhóm “{d.group}”</small>}
    <small>{[d.locked && "Đang đặt khoá", granted && `Được dùng đến ${granted.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`,
      d.allow_from && `Cho dùng ${d.allow_from}–${d.allow_to}`, d.daily_limit && `Tối đa ${dur(d.daily_limit * 60)}/ngày`, d.off_at && `Tự tắt lúc ${d.off_at}`]
      .filter(Boolean).join(" · ") || "Chưa đặt lịch"}</small>
    <small>{d.state?.endsWith("+p") ? "🛡️ Đã bật chống gỡ" : "⚠️ Chưa bật chống gỡ"}</small>
    {here && desktop()?.protect && !d.state?.endsWith("+p") && <button onClick={() => void desktop().protect()}>🛡️ Bật chống gỡ (cần mật khẩu quản trị Windows)</button>}
    {d.alerts?.map((a) => <p className="error" key={a.created_at}>⚠️ {new Date(a.created_at).toLocaleString("vi-VN")}: {a.body}</p>)}
    {admin && <div className="actions">
      {d.locked ? <button className="primary" onClick={() => void control("unlock", "0", "Đã bỏ khoá")}>🔓 Bỏ khoá</button>
        : <button onClick={() => void control("lock", undefined, "Đã gửi lệnh khoá")}>🔒 Khoá ngay</button>}
      <button onClick={() => void control("unlock", "30", "Mở thêm 30 phút")}>+30 phút</button>
      <button onClick={() => void control("unlock", "60", "Mở thêm 1 giờ")}>+1 giờ</button>
      <button onClick={() => void ask("Tắt máy sau bao nhiêu phút? (0 là tắt ngay)", "5").then((v) => {
        if (v !== null && /^\d+$/.test(v.trim())) void control("shutdown", v.trim(), "Đã gửi lệnh tắt máy"); })}>⏻ Tắt máy</button>
      <button onClick={() => void ask("Khởi động lại sau bao nhiêu phút? (0 là ngay)", "1").then((v) => {
        if (v !== null && /^\d+$/.test(v.trim())) void control("restart", v.trim(), "Đã gửi lệnh khởi động lại"); })}>🔄 Khởi động lại</button>
      <button onClick={() => void control("cancel", undefined, "Đã gửi lệnh huỷ tắt")}>Huỷ tắt</button>
      <button onClick={() => void ask("Lời nhắn hiện lên màn hình").then((v) => { if (v?.trim()) void control("message", v.trim()); })}>💬 Nhắn</button>
      <button onClick={() => setEdit(!edit)}>⏰ Lịch</button>
      <button onClick={() => confirm(`Gỡ "${d.name}" khỏi quản lý? Số liệu của máy sẽ bị xoá.`) && void control("remove", undefined, "Đã gỡ")}>Gỡ máy</button>
    </div>}
    {sent && <small role="status">{sent}</small>}
    {admin && edit && <form className="policy" onSubmit={savePolicy}>
      <label>Được dùng từ<input type="time" name="allow_from" defaultValue={d.allow_from ?? ""} /></label>
      <label>đến<input type="time" name="allow_to" defaultValue={d.allow_to ?? ""} /></label>
      <label>Tối đa mỗi ngày (phút)<input type="number" name="daily_limit" min={1} max={1440} defaultValue={d.daily_limit ?? ""} /></label>
      <label>Tự tắt máy lúc<input type="time" name="off_at" defaultValue={d.off_at ?? ""} /></label>
      <label>Mã mở khoá khi mất mạng<input type="password" name="pin" inputMode="numeric" autoComplete="new-password" placeholder={d.has_pin ? "Đã đặt, để trống nếu giữ" : "6–10 chữ số"} /></label>
      <small>Để trống ô nào là bỏ giới hạn đó.</small><button className="primary">Lưu lịch</button>
    </form>}
    {days.length ? <>
      <div className="actions">{days.map((x) => <button key={x} className={x === shown ? "primary" : ""} onClick={() => setDay(x)}>{dayName(x)}<br /><small>{dur(sum(x))}</small></button>)}</div>
      {apps.slice(0, 12).map((a) => <div className="use" key={a.app}><span>{a.app}</span><small>{dur(a.seconds)}</small>
        <i style={{ width: `${Math.max(3, a.seconds / apps[0].seconds * 100)}%` }} /></div>)}
    </> : <small>Chưa có số liệu sử dụng.</small>}
  </div>;
}
