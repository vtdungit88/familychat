// Gửi thông báo đẩy. Chỉ cơ sở dữ liệu gọi được (kiểm tra x-push-secret).
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function vapid() {
  let { data } = await db.rpc("svc_vapid", { pub: null, priv: null });
  if (!data?.publicKey) {
    const k = webpush.generateVAPIDKeys();
    ({ data } = await db.rpc("svc_vapid", { pub: k.publicKey, priv: k.privateKey }));
  }
  return data as { publicKey: string; privateKey: string };
}

Deno.serve(async (req) => {
  const ok = await db.rpc("svc_push_secret_ok", { secret: req.headers.get("x-push-secret") ?? "" });
  if (!ok.data) return new Response("forbidden", { status: 403 });
  const { kind, id } = await req.json();
  const keys = await vapid();
  if (kind === "init") return new Response("ready");
  const { data, error } = await db.rpc("svc_push_targets", { kind, id });
  if (error) return new Response(error.message, { status: 500 });
  if (!data) return new Response("skip");
  webpush.setVapidDetails("https://vtdungit88.github.io/familychat/", keys.publicKey, keys.privateKey);
  const gone: string[] = [];
  const results = await Promise.all((data.subs as any[]).map(async (sub) => {
    try {
      const r = await webpush.sendNotification(sub, JSON.stringify(data.payload), { TTL: data.payload.call ? 45 : 86400, urgency: "high", timeout: 8000 });
      return r.statusCode;
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) gone.push(sub.endpoint);
      console.error("push", e.statusCode, e.message);
      return e.statusCode ?? e.message;
    }
  }));
  if (gone.length) await db.rpc("svc_push_gone", { endpoints: gone });
  return new Response(JSON.stringify({ results }));
});
