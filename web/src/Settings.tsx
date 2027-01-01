import { useEffect, useState } from "react";
import { sb, rpc, email, tell, type Me } from "./api";
import { enablePush, install, installed, isDesktopApp, isWindows, desktopDownload } from "./device";
import { ask } from "./ask";
import { Avatar, avatars, pickImage, shrink } from "./Avatar";
import { SystemAdmin } from "./SystemAdmin";
import { passwordRule, strong } from "./password";

export function Settings({ me, back, onLogout }: { me: Me; back: () => void; onLogout: () => void }) {
  const [version, setVersion] = useState("");
  const [name, setName] = useState(me.display_name), [photo, setPhoto] = useState(avatars.get(me.id) ?? me.avatar);
  useEffect(() => { void (window as any).familyDesktop?.version?.().then(setVersion); }, []);

  async function changePhoto() {
    const file = await pickImage(); if (!file) return;
    try { const avatar = await shrink(file); await rpc("set_profile", { avatar }); avatars.set(me.id, avatar); setPhoto(avatar); } catch (e) { tell(e); }
  }
  async function changeName() {
    const next = (await ask("Tên hiển thị", name))?.trim(); if (!next || next === name) return;
    try { await rpc("set_profile", { name: next }); me.display_name = next; setName(next); } catch (e) { tell(e); }
  }
  async function changePassword() {
    const current = await ask("Mật khẩu hiện tại", "", "password"); if (!current) return;
    const next = await ask("Mật khẩu mới: từ 8 ký tự, có chữ hoa, chữ thường, ký tự đặc biệt", "", "password"); if (!next) return;
    try {
      if (!strong(next)) throw new Error(passwordRule);
      const check = await sb.auth.signInWithPassword({ email: email(me.username), password: current });
      if (check.error) throw new Error("Mật khẩu hiện tại không đúng");
      const r = await sb.auth.updateUser({ password: next });
      if (r.error) throw new Error(r.error.message);
      await sb.auth.signOut({ scope: "others" });
      alert("Đã đổi mật khẩu. Các thiết bị khác sẽ bị đăng xuất.");
    } catch (e) { tell(e); }
  }

  return <div className="page"><div className="bar"><button onClick={back}>←</button><b>Cài đặt</b></div><div className="scroll">
    <div className="profile"><button className="me-btn" onClick={() => void changePhoto()} aria-label="Đổi ảnh đại diện"><Avatar src={photo} label={name} className="big" /></button>
      <div><b>{name}</b><small>@{me.username}{me.super && " · Quản trị hệ thống"}{version && ` · bản Windows ${version}`}</small></div></div>
    <div className="actions">
      {!installed() && <button onClick={() => void install()}>📲 Cài ứng dụng</button>}
      {!isDesktopApp && <button onClick={() => enablePush(true).then(() => alert("Đã bật thông báo trên thiết bị này")).catch(tell)}>🔔 Bật thông báo</button>}
      {isWindows && !isDesktopApp && <button onClick={() => window.location.assign(desktopDownload)}>💻 Tải bản cho Windows (chạy ngầm)</button>}
      <button onClick={() => void changePhoto()}>🖼️ Đổi ảnh đại diện</button>
      <button onClick={() => void changeName()}>✏️ Đổi tên hiển thị</button>
      <button onClick={changePassword}>Đổi mật khẩu</button>
      <button onClick={onLogout}>Đăng xuất</button></div>
    {me.super && <SystemAdmin me={me} />}
  </div></div>;
}
