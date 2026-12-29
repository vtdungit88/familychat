// Xoá vật lý tệp hết hạn. Gọi công khai cũng vô hại: chỉ xoá những gì đã quá hạn hoặc mồ côi.
import { createClient } from "npm:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async () => {
  const { data, error } = await db.rpc("svc_expired");
  if (error) return new Response(error.message, { status: 500 });
  const paths = data as string[];
  if (paths.length) {
    const r = await db.storage.from("files").remove(paths);
    if (r.error) return new Response(r.error.message, { status: 500 });
  }
  await db.rpc("svc_purged", { paths });
  return new Response(JSON.stringify({ removed: paths.length }));
});
