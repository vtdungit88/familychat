import { useState, type FormEvent } from "react";
import { rpc, tell, type Friend } from "./api";
import { Avatar } from "./Avatar";

export type Found = { id: string; name: string; username: string; avatar: string | null; state: "friend" | "sent" | "received" | "none" };
export const relation = { friend: "✓ Bạn bè", sent: "Đã gửi lời mời", received: "Đang mời bạn kết bạn", none: "Chưa kết bạn" } as const;

export function Contacts({ friends, start, back, person, find, changed, join }: {
  friends: Friend[]; back: () => void; changed: () => void; join: (code: string) => Promise<void>;
  person: (id: string, name: string) => void; find: (username: string) => Promise<void>;
  start: (a: { kind: string; title?: string; member_ids: string[] }) => void }) {
  const [ids, setIds] = useState<string[]>([]), [name, setName] = useState(""), [user, setUser] = useState(""), [code, setCode] = useState("");
  const answer = (target: string, accept: boolean) => () => rpc("friend_answer", { target, accept }).then(changed).catch(tell);
  const search = (e: FormEvent) => { e.preventDefault(); if (user.trim()) void find(user).then(() => setUser("")).catch(tell); };
  const enter = (e: FormEvent) => { e.preventDefault(); if (code.trim()) void join(code).then(() => setCode("")).catch(tell); };
  const invites = friends.filter((f) => f.state === "received"), others = friends.filter((f) => f.state !== "received");

  return <div className="page"><div className="bar"><button onClick={back}>←</button><b>Danh bạ</b></div>
    <div className="scroll">
      <h3>Thêm bạn</h3>
      <form className="add-friend" onSubmit={search}>
        <input placeholder="Nhập tên tài khoản của bạn bè" value={user} autoCapitalize="none" autoCorrect="off" onChange={(e) => setUser(e.target.value)} />
        <button className="primary">Tìm</button></form>
      {invites.length > 0 && <><h3>Lời mời kết bạn ({invites.length})</h3>
        {invites.map((f) => <div className="item" key={f.id}>
          <Avatar id={f.id} label={f.name} /><span className="grow"><b>{f.name}</b><small>@{f.username}</small></span>
          <button className="primary" onClick={answer(f.id, true)}>Đồng ý</button><button onClick={answer(f.id, false)}>Từ chối</button></div>)}</>}
      <h3>Vào nhóm bằng mã</h3>
      <form className="add-friend" onSubmit={enter}>
        <input placeholder="Nhập mã nhóm" value={code} autoCapitalize="characters" autoCorrect="off" onChange={(e) => setCode(e.target.value)} />
        <button className="primary">Vào nhóm</button></form>
      <h3>Tạo nhóm mới</h3>
      <div className="item"><input className="grow" placeholder="Tên nhóm" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button disabled={!name.trim()} onClick={() => start({ kind: "GROUP", title: name, member_ids: ids })}>Tạo nhóm{ids.length > 0 && ` (${ids.length + 1} người)`}</button>
        <small>Đánh dấu bạn bè bên dưới để thêm vào nhóm, hoặc tạo trước rồi gửi mã nhóm sau.</small></div>
      <h3>Bạn bè</h3>
      {!others.length && <p>Chưa có bạn bè. Nhập tên tài khoản ở ô “Thêm bạn” phía trên.</p>}
      {others.map((f) => <div className="item" key={f.id}>
        {f.state === "friend" && <label className="check"><input type="checkbox" aria-label={`Chọn ${f.name}`} checked={ids.includes(f.id)}
          onChange={(e) => setIds(e.target.checked ? [...ids, f.id] : ids.filter((i) => i !== f.id))} /></label>}
        <Avatar id={f.id} label={f.name} />
        <button className="peer grow" onClick={() => person(f.id, f.name)}>{f.name}<small>@{f.username}{f.state === "sent" && " · đang chờ đồng ý"}</small></button>
        {f.state === "friend" ? <button onClick={() => start({ kind: "DIRECT", member_ids: [f.id] })}>Nhắn tin</button>
          : <button onClick={answer(f.id, false)}>Thu hồi lời mời</button>}</div>)}
    </div></div>;
}
