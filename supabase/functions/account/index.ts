// Các việc cần quyền quản trị Auth: đăng ký tự do; xoá tài khoản, đặt lại mật khẩu (chỉ quản trị hệ thống)
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
class Fail extends Error { constructor(public status: number, message: string) { super(message); } }
const check = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
const text = (v: unknown, re: RegExp, message: string) => { const s = typeof v === "string" ? v.trim() : ""; if (!re.test(s)) throw new Fail(400, message); return s; };

const strong = (p: string) => p.length >= 8 && p.length <= 72 && /\p{Ll}/u.test(p) && /\p{Lu}/u.test(p) && /[^\p{L}\p{N}\s]/u.test(p);

async function createUser(b: any) {
  const username = text(b.username?.toLowerCase?.(), /^[a-z0-9._-]{3,30}$/, "Tên đăng nhập gồm 3-30 ký tự a-z, 0-9, . _ -");
  const name = text(b.displayName, /^.{1,50}$/, "Hãy nhập tên hiển thị");
  const password = typeof b.password === "string" ? b.password : "";
  if (!strong(password)) throw new Fail(400, "Mật khẩu từ 8 ký tự, có chữ hoa, chữ thường và ký tự đặc biệt");
  const { data, error } = await db.auth.admin.createUser({ email: `${username}@familychat.invalid`, password, email_confirm: true });
  if (error) throw new Fail(409, error.message.includes("already") ? "Tên đăng nhập đã có người dùng" : error.message);
  return { id: data.user.id, username, name };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    if (b.action === "register") {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "?";
      if (!check(await db.rpc("svc_hit", { ip }))) throw new Fail(429, "Thử quá nhiều lần, hãy đợi 10 phút");
      const u = await createUser(b);
      const r = await db.from("profiles").insert({ id: u.id, username: u.username, display_name: u.name });
      if (r.error) { await db.auth.admin.deleteUser(u.id); throw new Fail(409, r.error.message); }
      return reply({ ok: true });
    }

    // từ đây chỉ quản trị hệ thống
    const { data: auth } = await db.auth.getUser(req.headers.get("authorization")?.replace("Bearer ", "") ?? "");
    const me = auth.user && (await db.from("profiles").select("*").eq("id", auth.user.id).single()).data;
    if (!me || me.status !== "ACTIVE" || !me.super) throw new Fail(403, "Bạn không đủ quyền");
    const t = (await db.from("profiles").select("*").eq("id", b.userId).single()).data;
    if (!t || t.id === me.id) throw new Fail(403, "Bạn không đủ quyền");
    if (b.action === "delete") {
      // xoá hẳn: tin nhắn của người này mất theo; tệp trên máy chủ được hàm dọn dẹp xoá sau
      check(await db.auth.admin.deleteUser(t.id));
      await db.from("audit").insert({ actor: me.id, action: "member.delete", target: t.username });
      return reply({ ok: true });
    } else if (b.action === "reset") {
      // mật khẩu tạm cũng đủ chữ hoa, chữ thường, ký tự đặc biệt
      const temporary = "Fc@" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
      check(await db.auth.admin.updateUserById(t.id, { password: temporary }));
      await db.from("audit").insert({ actor: me.id, action: "member.reset_password", target: t.username });
      return reply({ temporary });
    }
    throw new Fail(400, "Thao tác không hợp lệ");
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Lỗi máy chủ" }, 500);
  }
});
