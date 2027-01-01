export type Action = { label: string; danger?: boolean; run: () => void };
/** Bảng thao tác cho một tin nhắn hoặc một nhóm */
export function MsgMenu({ heading, actions, close, top }: { top?: React.ReactNode; heading: string; actions: Action[]; close: () => void }) {
  return <div className="sheet-back" onClick={close}>
    <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
      <small>{heading}</small>
      {top}
      {actions.map((a) => <button key={a.label} role="menuitem" className={a.danger ? "danger" : ""} onClick={() => { close(); a.run(); }}>{a.label}</button>)}
      <button onClick={close}>Đóng</button>
    </div>
  </div>;
}
