import type { Msg } from "./api";

export type Action = { label: string; danger?: boolean; run: () => void };
/** Bảng thao tác hiện ra khi chạm vào một tin nhắn */
export function MsgMenu({ msg, actions, close }: { msg: Msg; actions: Action[]; close: () => void }) {
  return <div className="sheet-back" onClick={close}>
    <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
      <small>{msg.deleted_at ? "Tin nhắn đã thu hồi" : msg.body?.slice(0, 80) ?? msg.files[0]?.name}</small>
      {actions.map((a) => <button key={a.label} role="menuitem" className={a.danger ? "danger" : ""} onClick={() => { close(); a.run(); }}>{a.label}</button>)}
      <button onClick={close}>Đóng</button>
    </div>
  </div>;
}
