import { useState } from "react";
import { rpc, tell, type Conv, type Me, type Person } from "./api";
import { Avatar, pickImage, shrink } from "./Avatar";
import { ask } from "./ask";

/** Thông tin nhóm: thành viên, mã nhóm, quyền của chủ nhóm */
export function GroupPanel({ me, conv, contacts, online, person, changed, left, close }: {
  me: Me; conv: Conv; contacts: Person[]; online: Set<string>; person: (id: string, name: string) => void;
  changed: () => void; left: () => void; close: () => void }) {
  const [adding, setAdding] = useState(false), [ids, setIds] = useState<string[]>([]);
  const owner = conv.owner_id === me.id, members = conv.members ?? [];
  const outside = contacts.filter((c) => !members.some((m) => m.id === c.id));
  const run = (fn: string, args: object, warn?: string) => () => {
    if (warn && !confirm(warn)) return;
    void rpc(fn, { conv: conv.id, ...args }).then(changed).catch(tell);
  };
  async function photo() {
    const file = await pickImage(); if (!file) return;
    try { await rpc("set_group_avatar", { conv: conv.id, avatar: await shrink(file) }); changed(); } catch (e) { tell(e); }
  }
  async function rename() {
    const title = (await ask("Tên nhóm mới", conv.title!))?.trim();
    if (title && title !== conv.title) run("group_rename", { title })();
  }
  const end = (fn: string, warn: string) => () => { if (confirm(warn)) void rpc(fn, { conv: conv.id }).then(() => { close(); left(); changed(); }).catch(tell); };

  return <div className="sheet-back" onClick={close}><div className="sheet panel" role="dialog" aria-label="Thông tin nhóm" onClick={(e) => e.stopPropagation()}>
    <div className="panel-head"><Avatar src={conv.avatar} label="👥" className="big" /><b>{conv.title}</b><small>{members.length} thành viên</small>
      <div className="actions"><button onClick={() => void photo()}>🖼️ Đổi ảnh</button>
        {owner && <button onClick={() => void rename()}>✏️ Đổi tên</button>}
        <button onClick={() => { setAdding(!adding); setIds([]); }}>➕ Thêm bạn vào nhóm</button></div></div>

    {adding && <div className="panel-part">
      {!outside.length && <small>Bạn bè của bạn đã ở trong nhóm hết. Có thể gửi mã nhóm cho người khác.</small>}
      {outside.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={ids.includes(p.id)}
        onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((i) => i !== p.id))} /><Avatar id={p.id} label={p.display_name} className="small" />{p.display_name}</label>)}
      {ids.length > 0 && <button className="primary" onClick={() => { run("group_add", { member_ids: ids })(); setAdding(false); }}>Thêm {ids.length} người</button>}
    </div>}

    <div className="panel-part"><b>Mã nhóm</b>
      {conv.join_code ? <><p className="code">{conv.join_code}</p><small>Ai có mã này vào được nhóm (Danh bạ → Vào nhóm bằng mã).</small></>
        : <small>Đang tắt vào nhóm bằng mã.</small>}
      <div className="actions">{conv.join_code && <button onClick={() => void navigator.clipboard.writeText(conv.join_code!).then(() => alert("Đã chép mã nhóm")).catch(tell)}>📋 Chép mã</button>}
        {owner && <button onClick={run("group_code", { active: true }, "Tạo mã mới? Mã cũ sẽ mất hiệu lực.")}>Mã mới</button>}
        {owner && conv.join_code && <button onClick={run("group_code", { active: false })}>Tắt mã</button>}</div></div>

    <div className="panel-part"><b>Thành viên</b>
      {members.map((m) => {
        const role = m.id === conv.owner_id ? "👑 Chủ nhóm" : m.id === conv.helper_id ? "💻 Cùng quản lý máy" : "Thành viên";
        return <div className="item" key={m.id}><Avatar id={m.id} label={m.name} className="small" />
          <button className="peer grow" onClick={() => m.id !== me.id && person(m.id, m.name)}>{m.name}{m.id === me.id && " (bạn)"}<small>{role}{online.has(m.id) && " · 🟢"}</small></button>
          {owner && m.id !== me.id && <div className="actions">
            <button onClick={run("group_role", { target: m.id === conv.helper_id ? null : m.id, role: "helper" },
              m.id === conv.helper_id ? undefined : `Cho ${m.name} cùng quản lý các máy tính được chia sẻ vào nhóm?`)}>{m.id === conv.helper_id ? "Gỡ quyền máy" : "Giao quản lý máy"}</button>
            <button onClick={run("group_role", { target: m.id, role: "owner" }, `Chuyển quyền chủ nhóm cho ${m.name}?`)}>Làm chủ nhóm</button>
            <button className="danger" onClick={run("group_remove", { target: m.id }, `Mời ${m.name} ra khỏi nhóm?`)}>Mời ra</button></div>}
        </div>;
      })}</div>

    <button className="danger" onClick={end("leave_group", owner ? "Rời nhóm? Quyền chủ nhóm sẽ chuyển cho người khác." : "Rời nhóm này?")}>🚪 Rời nhóm</button>
    {owner && <button className="danger" onClick={end("group_delete", `Xoá nhóm "${conv.title}"? Toàn bộ tin nhắn và tệp của nhóm sẽ mất với mọi người.`)}>🗑️ Xoá nhóm</button>}
    <button onClick={close}>Đóng</button>
  </div></div>;
}
