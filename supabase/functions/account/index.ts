// Các việc cần quyền quản trị Auth: cài đặt lần đầu, đăng ký bằng mã gia đình, từ chối, đặt lại mật khẩu
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
class Fail extends Error { constructor(public status: number, message: string) { super(message); } }
const check = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
const text = (v: unknown, re: RegExp, message: string) => { const s = typeof v === "string" ? v.trim() : ""; if (!re.test(s)) throw new Fail(400, message); return s; };

async function createUser(b: any) {
  const username = text(b.username?.toLowerCase?.(), /^[a-z0-9._-]{3,30}$/, "Tên đăng nhập gồm 3-30 ký tự a-z, 0-9, . _ -");
  const name = text(b.displayName, /^.{1,50}$/, "Hãy nhập tên hiển thị");
  const password = typeof b.password === "string" ? b.password : "";
  if (password.length < 8 || password.length > 72) throw new Fail(400, "Mật khẩu từ 8 đến 72 ký tự");
  const { data, error } = await db.auth.admin.createUser({ email: `${username}@familychat.invalid`, password, email_confirm: true });
  if (error) throw new Fail(409, error.message.includes("already") ? "Tên đăng nhập đã có người dùng" : error.message);
  return { id: data.user.id, username, name };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    if (b.action === "setup" || b.action === "register") {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "?";
      if (!check(await db.rpc("svc_hit", { ip }))) throw new Fail(429, "Thử quá nhiều lần, hãy đợi 10 phút");
      const secret = String(b.action === "setup" ? b.setupToken : b.inviteCode);
      if (!check(await db.rpc("svc_check", { kind: b.action, secret })))
        throw new Fail(403, b.action === "setup" ? "Mã cài đặt không đúng hoặc đã dùng" : "Mã gia đình không đúng hoặc đã bị thu hồi");
      if (b.action === "register") {
        const { count } = await db.from("profiles").select("*", { count: "exact", head: true }).eq("status", "PENDING");
        if ((count ?? 0) >= 20) throw new Fail(429, "Đang có quá nhiều yêu cầu chờ duyệt");
      }
      const family = b.action === "setup" ? text(b.familyName, /^.{1,50}$/, "Hãy đặt tên gia đình") : "";
      const u = await createUser(b);
      const r = b.action === "setup"
        ? await db.rpc("svc_setup", { uid: u.id, family, username: u.username, display_name: u.name })
        : await db.from("profiles").insert({ id: u.id, username: u.username, display_name: u.name });
      if (r.error) { await db.auth.admin.deleteUser(u.id); throw new Fail(409, r.error.message); }
      return reply(b.action === "setup" ? { inviteCode: r.data } : { status: "PENDING" });
    }

    // từ đây cần đăng nhập với quyền quản trị
    const { data: auth } = await db.auth.getUser(req.headers.get("authorization")?.replace("Bearer ", "") ?? "");
    const me = auth.user && (await db.from("profiles").select("*").eq("id", auth.user.id).single()).data;
    if (!me || me.status !== "ACTIVE" || me.role === "MEMBER") throw new Fail(403, "Bạn không đủ quyền");
    const t = (await db.from("profiles").select("*").eq("id", b.userId).single()).data;
    if (!t || t.id === me.id || t.role === "OWNER" || (me.role === "ADMIN" && t.role !== "MEMBER")) throw new Fail(403, "Bạn không đủ quyền");
    if (b.action === "reject") {
      if (t.status !== "PENDING") throw new Fail(400, "Chỉ từ chối được yêu cầu đang chờ");
      check(await db.auth.admin.deleteUser(t.id));
    } else if (b.action === "reset") {
      const temporary = crypto.randomUUID().replaceAll("-", "").slice(0, 14);
      check(await db.auth.admin.updateUserById(t.id, { password: temporary }));
      await db.from("audit").insert({ actor: me.id, action: "member.reset_password", target: t.username });
      return reply({ temporary });
    } else throw new Fail(400, "Thao tác không hợp lệ");
    await db.from("audit").insert({ actor: me.id, action: "member.reject", target: t.username });
    return reply({ ok: true });
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Lỗi máy chủ" }, 500);
  }
});
