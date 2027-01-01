import { useEffect, useState } from "react";
import { rpc, account, tell, type Me } from "./api";

type User = { id: string; username: string; display_name: string; status: string; super: boolean; created_at: string; last_seen: string | null };
const day = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

/** Dành cho quản trị hệ thống: quản lý tài khoản, không đọc được trò chuyện */
export function SystemAdmin({ me }: { me: Me }) {
  const [users, setUsers] = useState<User[]>(), [secret, setSecret] = useState(""), [search, setSearch] = useState("");
  const load = () => rpc<User[]>("super_users").then(setUsers).catch(tell);
  useEffect(() => { void load(); }, []);
  const run = (fn: () => Promise<unknown>, warn: string) => () => { if (confirm(warn)) void fn().then(load).catch(tell); };
  if (!users) return null;
  const q = search.trim().toLowerCase();
  return <>
    <h3>Quản lý tài khoản ({users.length})</h3>
    <div className="add-friend"><input type="search" placeholder="Tìm tài khoản" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
    {secret && <div className="card"><b>Mật khẩu tạm (chỉ hiện một lần)</b><p className="code">{secret}</p></div>}
    {users.filter((u) => `${u.username} ${u.display_name}`.toLowerCase().includes(q)).map((u) => <div className="item" key={u.id}>
      <div className="grow"><b>{u.display_name}</b><small>@{u.username} · tạo ngày {day(u.created_at)}{u.last_seen && ` · hoạt động ${day(u.last_seen)}`}{u.status !== "ACTIVE" && " · Đã khoá"}</small></div>
      {u.id !== me.id && <div className="actions">
        <button onClick={run(() => rpc("super_lock", { target: u.id, locked: u.status === "ACTIVE" }), `${u.status === "ACTIVE" ? "Khoá" : "Mở khoá"} ${u.display_name}?`)}>{u.status === "ACTIVE" ? "Khoá" : "Mở khoá"}</button>
        <button onClick={run(async () => setSecret(`@${u.username}: ${(await account({ action: "reset", userId: u.id })).temporary}`), `Đặt lại mật khẩu của ${u.display_name}?`)}>Đặt lại mật khẩu</button>
        <button className="danger" onClick={run(() => account({ action: "delete", userId: u.id }), `Xoá hẳn tài khoản ${u.display_name}? Tin nhắn của người này sẽ mất và không khôi phục được.`)}>Xoá</button>
      </div>}
    </div>)}
  </>;
}
