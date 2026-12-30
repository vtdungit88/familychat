import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { sb, rpc, account, email, icon, type Me } from "./api";
import { Home } from "./Home";
import { Banners } from "./Banners";
import "./refresh";
import "./style.css";

type Field = [name: string, label: string, type?: string];
function Form({ fields, submit, onSubmit }: { fields: Field[]; submit: string; onSubmit: (v: any) => Promise<unknown> }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    try { await onSubmit(Object.fromEntries(new FormData(e.currentTarget))); }
    catch (x) { setError((x as Error).message); }
    setBusy(false);
  }
  return <form onSubmit={send}>
    {fields.map(([name, label, type]) => <label key={name}>{label}
      <input name={name} type={type ?? "text"} required autoCapitalize={name === "username" || type ? "none" : undefined}
        autoComplete={name === "username" ? "username" : type === "password" ? (name === "password" ? "current-password" : "off") : "off"} /></label>)}
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{submit}</button>
  </form>;
}

const fields: Field[] = [["displayName", "Tên hiển thị"], ["username", "Tên đăng nhập (không dấu)"], ["password", "Mật khẩu (từ 8 ký tự)", "password"]];

function App() {
  const [status, setStatus] = useState<{ initialized: boolean; familyName: string | null }>();
  const [me, setMe] = useState<Me | null>();
  const [mode, setMode] = useState<"login" | "join" | "sent">("login");
  const [code, setCode] = useState("");
  const [offline, setOffline] = useState(false);
  const load = async () => {
    try {
      setStatus(await rpc("app_status"));
      const { data } = await sb.auth.getSession();
      if (!data.session) return setMe(null);
      const r = await sb.from("profiles").select("*").eq("id", data.session.user.id).maybeSingle();
      if (r.error) throw r.error;
      if (r.data?.status !== "ACTIVE") { await sb.auth.signOut(); return setMe(null); }
      setMe(r.data as Me);
    } catch { setOffline(true); }
  };
  useEffect(() => { void load(); }, []);
  async function login(v: { username: string; password: string }) {
    const { error } = await sb.auth.signInWithPassword({ email: email(v.username), password: v.password });
    if (error) throw new Error(error.status === 429 ? "Thử quá nhiều lần, hãy đợi một chút" : "Sai tên đăng nhập hoặc mật khẩu");
    const { data } = await sb.auth.getUser();
    const p = await sb.from("profiles").select("status").eq("id", data.user!.id).maybeSingle();
    if (p.data?.status !== "ACTIVE") {
      await sb.auth.signOut();
      throw new Error(p.data?.status === "PENDING" ? "Tài khoản đang chờ quản trị viên duyệt" : "Tài khoản đã bị khoá");
    }
    await load();
  }

  if (offline) return <main className="shell"><div className="card"><h2>Chưa kết nối được máy chủ gia đình</h2>
    <button className="primary" onClick={() => location.reload()}>Thử lại</button></div></main>;
  if (!status || me === undefined) return null;
  if (me && !code) return <Home me={me} family={status.familyName!} onLogout={() => location.reload()} />;

  return <main className="shell login">
    <header><img src={icon} alt="" /><div><h1>{status.familyName ?? "FamilyChat"}</h1><p>Không gian riêng của gia đình</p></div></header>
    <Banners notify={false} />
    <section className="card">
      {code ? <>
        <h2>Mã gia đình</h2><p className="code">{code}</p>
        <p>Hãy chép lại ngay. Mã chỉ hiện một lần; gửi riêng cho người thân để họ xin tham gia.</p>
        <button className="primary" onClick={() => setCode("")}>Tôi đã lưu mã</button>
      </> : !status.initialized ? <>
        <h2>Cài đặt máy chủ gia đình</h2><p>Người đầu tiên là chủ gia đình. Nhập mã cài đặt do người dựng máy chủ cung cấp.</p>
        <Form submit="Tạo gia đình" fields={[["setupToken", "Mã cài đặt", "password"], ["familyName", "Tên gia đình"], ...fields]}
          onSubmit={async (v) => { setCode((await account({ ...v, action: "setup" })).inviteCode); await login(v); }} />
      </> : mode === "sent" ? <>
        <h2>Đã gửi yêu cầu</h2><p>Hãy nhờ quản trị viên duyệt, rồi đăng nhập.</p>
        <button className="primary" onClick={() => setMode("login")}>Về trang đăng nhập</button>
      </> : <>
        <h2>{mode === "login" ? "Đăng nhập" : "Xin gia nhập"}</h2>
        <Form key={mode} submit={mode === "login" ? "Đăng nhập" : "Gửi yêu cầu"}
          fields={mode === "login" ? [["username", "Tên đăng nhập"], ["password", "Mật khẩu", "password"]] : [["inviteCode", "Mã gia đình"], ...fields]}
          onSubmit={async (v) => { if (mode === "login") await login(v); else { await account({ ...v, action: "register" }); setMode("sent"); } }} />
        <button className="link" onClick={() => setMode(mode === "login" ? "join" : "login")}>
          {mode === "login" ? "Tôi có mã gia đình, muốn tham gia" : "Tôi đã có tài khoản"}</button>
      </>}
    </section>
  </main>;
}
if ("serviceWorker" in navigator) void navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js");
createRoot(document.getElementById("root")!).render(<App />);
