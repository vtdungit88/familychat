import { createClient } from "@supabase/supabase-js";

// Khoá "publishable" được phép công khai; dữ liệu được bảo vệ bằng RLS trong cơ sở dữ liệu
export const sb = createClient(
  import.meta.env.VITE_SUPABASE_URL ?? "https://zfeltssmgfqdctuskwgj.supabase.co",
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_pk03_5fcJdqtcmA2Fu6lpQ_ZuTkk-8j");

export type Me = { id: string; username: string; display_name: string; status: string; super: boolean; avatar: string | null };
export type Person = { id: string; username: string; display_name: string; avatar: string | null; last_seen: string | null };
export type Friend = { id: string; name: string; username: string; state: "friend" | "sent" | "received" };
export type Conv = { id: number; type: "DIRECT" | "GROUP" | "CLOUD"; title: string | null; avatar: string | null; owner_id: string | null; helper_id: string | null;
  join_code: string | null; unread: number; last_id: number; preview: string | null; last_at: string | null;
  members: { id: string; name: string; read: number; delivered: number }[] | null };
export type Msg = { id: number; conversation_id: number; sender_id: string; body: string | null; system: boolean; created_at: string;
  edited_at: string | null; deleted_at: string | null; sender: { display_name: string } | null;
  reply_to: number | null; reactions: { user_id: string; emoji: string }[];
  files: { path: string; name: string; mime: string; size: number; expires_at: string; deleted_at: string | null }[] };

export const email = (username: string) => `${username.trim().toLowerCase()}@familychat.invalid`;
export async function rpc<T = any>(fn: string, args?: object): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export async function account(body: object): Promise<any> {
  const { data, error } = await sb.functions.invoke("account", { body });
  if (error) throw new Error((await (error as any).context?.json?.().catch(() => null))?.error ?? "Không kết nối được máy chủ");
  return data;
}
export async function messages(conv: number, before?: number): Promise<Msg[]> {
  let q = sb.from("messages").select("*, sender:profiles!messages_sender_id_fkey(display_name), files(*), reactions(user_id, emoji)").eq("conversation_id", conv).order("id", { ascending: false }).limit(30);
  if (before) q = q.lt("id", before);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data as Msg[]).reverse();
}
export const tell = (e: unknown) => alert((e as Error).message);
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export const icon = import.meta.env.BASE_URL + "icon-192.png";
