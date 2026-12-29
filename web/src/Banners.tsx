import { useEffect, useState } from "react";
import { install, installed, onInstallChange, enablePush, pushSupported, isIOS } from "./device";
import { tell } from "./api";

const hidden = (k: string) => { try { return Number(localStorage.getItem(k) ?? 0) > Date.now(); } catch { return false; } };
const snooze = (k: string) => { try { localStorage.setItem(k, String(Date.now() + 3 * 86400_000)); } catch { /* bỏ qua */ } };

/** Lời mời cài ứng dụng và xin quyền thông báo */
export function Banners({ notify }: { notify: boolean }) {
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  useEffect(() => onInstallChange(refresh), []);
  useEffect(() => { if (notify) void enablePush(false).catch(() => {}); }, [notify]); // đã cho phép thì đăng ký lại

  const showInstall = !installed() && !hidden("fc-hide-install");
  // iPhone chưa cài thì chưa bật thông báo được, nên chỉ mời cài trước
  const showNotify = notify && pushSupported() && Notification.permission === "default" && !hidden("fc-hide-notify");
  const showIosHint = notify && isIOS && !installed() && !pushSupported();
  return <>
    {showNotify && <div className="banner"><span>🔔 <b>Bật thông báo</b> để không lỡ tin nhắn và cuộc gọi</span>
      <button className="primary" onClick={() => enablePush(true).catch(tell).finally(refresh)}>Cho phép</button>
      <button onClick={() => { snooze("fc-hide-notify"); refresh(); }}>Để sau</button></div>}
    {showInstall && <div className="banner"><span>📲 <b>Cài FamilyChat</b> vào màn hình chính{showIosHint ? " để nhận được thông báo" : ""}</span>
      <button className="primary" onClick={() => void install()}>Cài đặt</button>
      <button onClick={() => { snooze("fc-hide-install"); refresh(); }}>Để sau</button></div>}
  </>;
}
