import { useEffect, useState } from "react";
import { sb, rpc, account, email, tell, type Me } from "./api";
import { enablePush, install, installed, isDesktopApp, isWindows, desktopDownload } from "./device";
import { ask } from "./ask";
import { renameGroup, deleteGroup } from "./groups";

const actions: Record<string, string> = { "family.create": "Tạo gia đình", approve: "Duyệt", suspend: "Khoá", ADMIN: "Cấp quyền quản trị", MEMBER: "Gỡ quyền quản trị",
  "member.reject": "Từ chối", "member.reset_password": "Đặt lại mật khẩu", "invite.rotate": "Đổi mã gia đình", "invite.revoke": "Thu hồi mã", "group.rename": "Đổi tên nhóm", "group.delete": "Xoá nhóm",
  "device.add": "Thêm máy", "device.lock": "Khoá máy", "device.unlock": "Mở khoá máy", "device.shutdown": "Tắt máy", "device.restart": "Khởi động lại máy", "device.cancel": "Huỷ tắt máy",
  "device.message": "Nhắn đến máy", "device.rename": "Đổi tên máy", "device.remove": "Gỡ máy", "device.policy": "Đặt lịch máy" };
const roles = { OWNER: "Chủ gia đình", ADMIN: "Quản trị", MEMBER: "Thành viên" } as const;
const states = { PENDING: "Chờ duyệt", ACTIVE: "Hoạt động", SUSPENDED: "Đã khoá" } as const;

export function Settings({ me, tick, back, onLogout }: { me: Me; tick: number; back: () => void; onLogout: () => void }) {
  const [data, setData] = useState<any>();
  const [groups, setGroups] = useState<{ id: number; type: string; title: string; members: number }[]>([]);
  const [version, setVersion] = useState("");
  useEffect(() => { void (window as any).familyDesktop?.version?.().then(setVersion); }, []);
  const [secret, setSecret] = useState<[string, string]>();
  const isAdmin = me.role !== "MEMBER";
  const load = () => {
    if (!isAdmin) return;
    void rpc("admin_overview").then(setData).catch(tell);
    void rpc("admin_groups").then(setGroups).catch(tell);
  };
  useEffect(load, [tick]);
  const act = (run: () => Promise<unknown>, ask?: string) => async () => {
    if (ask && !confirm(ask)) return;
    try { await run(); load(); } catch (e) { tell(e); }
  };
  const member = (target: string, action: string) => () => rpc("admin_member", { target, action });
  const invite = (active: boolean) => async () => { const code = await rpc("admin_invite", { active }); setSecret(code ? ["Mã gia đình mới", code] : undefined); };

  async function changePassword() {
    const current = await ask("Mật khẩu hiện tại", "", "password"); if (!current) return;
    const next = await ask("Mật khẩu mới (từ 8 ký tự)", "", "password"); if (!next) return;
    try {
      if (next.length < 8) throw new Error("Mật khẩu cần ít nhất 8 ký tự");
      const check = await sb.auth.signInWithPassword({ email: email(me.username), password: current });
      if (check.error) throw new Error("Mật khẩu hiện tại không đúng");
      const r = await sb.auth.updateUser({ password: next });
      if (r.error) throw new Error(r.error.message);
      await sb.auth.signOut({ scope: "others" });
      alert("Đã đổi mật khẩu. Các thiết bị khác sẽ bị đăng xuất.");
    } catch (e) { tell(e); }
  }

  return <div className="page"><div className="bar"><button onClick={back}>←</button><b>Cài đặt</b></div><div className="scroll">
    <p><b>{me.display_name}</b> (@{me.username}) · {roles[me.role]}{version && ` · bản Windows ${version}`}</p>
    <div className="actions">
      {!installed() && <button onClick={() => void install()}>📲 Cài ứng dụng</button>}
      {!isDesktopApp && <button onClick={() => enablePush(true).then(() => alert("Đã bật thông báo trên thiết bị này")).catch(tell)}>🔔 Bật thông báo</button>}
      {isWindows && !isDesktopApp && <button onClick={() => window.location.assign(desktopDownload)}>💻 Tải bản cho Windows (chạy ngầm)</button>}
      <button onClick={changePassword}>Đổi mật khẩu</button>
      <button onClick={onLogout}>Đăng xuất</button></div>
    {isAdmin && data && <>
      <h3>Thành viên</h3>
      {data.users.map((u: any) => <div className="item" key={u.id}>
        <div className="grow"><b>{u.display_name}</b> <small>@{u.username} · {roles[u.role as keyof typeof roles]} · {states[u.status as keyof typeof states]}</small></div>
        {u.id !== me.id && u.role !== "OWNER" && (me.role === "OWNER" || u.role === "MEMBER") && <div className="actions">
          {u.status !== "ACTIVE" && <button onClick={act(member(u.id, "approve"))}>{u.status === "PENDING" ? "Duyệt" : "Mở khoá"}</button>}
          {u.status === "PENDING" && <button onClick={act(() => account({ action: "reject", userId: u.id }), "Từ chối yêu cầu này?")}>Từ chối</button>}
          {u.status === "ACTIVE" && <>
            <button onClick={act(member(u.id, "suspend"), `Khoá ${u.display_name}?`)}>Khoá</button>
            <button onClick={act(async () => setSecret(["Mật khẩu tạm", (await account({ action: "reset", userId: u.id })).temporary]), `Đặt lại mật khẩu của ${u.display_name}?`)}>Đặt lại mật khẩu</button>
            {me.role === "OWNER" && <button onClick={act(member(u.id, u.role === "ADMIN" ? "MEMBER" : "ADMIN"))}>
              {u.role === "ADMIN" ? "Gỡ quản trị" : "Cấp quản trị"}</button>}</>}
        </div>}
      </div>)}
      <h3>Nhóm chat</h3>
      {groups.map((g) => <div className="item" key={g.id}>
        <div className="grow"><b>{g.title}</b> <small>{g.members} thành viên</small></div>
        <div className="actions"><button onClick={() => void renameGroup(g.id, g.title).then(load)}>Đổi tên</button>
          {g.type === "GROUP" && <button onClick={() => void deleteGroup(g.id, g.title).then(load)}>Xoá</button>}</div>
      </div>)}
      {me.role === "OWNER" && <><h3>Mã gia đình</h3><div className="actions">
        <button onClick={act(invite(true), "Tạo mã mới? Mã cũ sẽ mất hiệu lực.")}>Tạo mã mới</button>
        <button onClick={act(invite(false), "Ngừng nhận thành viên mới?")}>Thu hồi mã</button></div></>}
      {secret && <div className="card"><b>{secret[0]} (chỉ hiện một lần)</b><p className="code">{secret[1]}</p></div>}
      <h3>Lưu trữ</h3>
      <p>{data.storage.files} tệp · {(data.storage.bytes / 1048576).toFixed(1)} / {(data.storage.limitBytes / 1048576).toFixed(0)} MB · tự xoá sau {data.retentionDays} ngày</p>
      {data.storage.overdue > 0 && <p className="error">{data.storage.overdue} tệp quá hạn chưa xoá được. Kiểm tra nhật ký máy chủ.</p>}
      <h3>Nhật ký quản trị</h3>
      {data.log.map((l: any, i: number) => <p className="log" key={i}><small>{new Date(l.created_at).toLocaleString("vi-VN")}</small> {l.actor ?? "Máy chủ"}: {actions[l.action] ?? l.action} {l.target}</p>)}
    </>}
  </div></div>;
}
