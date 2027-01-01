import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { sb, account, email, icon, type Me } from "./api";
import { VersionInfo } from "./Version";
import { passwordRule, strong } from "./password";
import { Home } from "./Home";
import { Banners } from "./Banners";
import "./refresh";
import "./mobile";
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

const fields: Field[] = [["displayName", "Tên hiển thị"], ["username", "Tên đăng nhập (không dấu)"], ["password", "Mật khẩu", "password"], ["again", "Nhập lại mật khẩu", "password"]];

function App() {
  const [me, setMe] = useState<Me | null>();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [offline, setOffline] = useState(false);
  const load = async () => {
    try {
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
      throw new Error("Tài khoản đã bị khoá");
    }
    await load();
  }

  async function register(v: { username: string; password: string; again: string; displayName: string }) {
    if (!strong(v.password)) throw new Error(passwordRule);
    if (v.password !== v.again) throw new Error("Hai lần nhập mật khẩu chưa giống nhau");
    await account({ action: "register", username: v.username, password: v.password, displayName: v.displayName });
    await login(v);
  }

  if (offline) return <main className="shell"><div className="card"><h2>Chưa kết nối được máy chủ</h2>
    <button className="primary" onClick={() => location.reload()}>Thử lại</button></div></main>;
  if (me === undefined) return null;
  if (me) return <Home me={me} onLogout={() => location.reload()} />;

  return <main className="shell login">
    <header><img src={icon} alt="" /><div><h1>FamilyChat</h1><p>Nhắn tin, gọi điện, lập nhóm</p></div></header>
    <Banners notify={false} />
    <section className="card">
      <h2>{mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</h2>
      <Form key={mode} submit={mode === "login" ? "Đăng nhập" : "Đăng ký"}
        fields={mode === "login" ? [["username", "Tên đăng nhập"], ["password", "Mật khẩu", "password"]] : fields}
        onSubmit={(v) => mode === "login" ? login(v) : register(v)} />
      {mode === "register" && <small>{passwordRule}. Không cần số điện thoại hay email, nên hãy nhớ kỹ mật khẩu.</small>}
      <button className="link" onClick={() => setMode(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "Chưa có tài khoản? Đăng ký" : "Tôi đã có tài khoản"}</button>
    </section>
    <VersionInfo />
  </main>;
}
if ("serviceWorker" in navigator) void navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js");
createRoot(document.getElementById("root")!).render(<App />);
