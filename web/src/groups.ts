// Quản trị viên đổi tên hoặc xoá nhóm
import { rpc, tell } from "./api";
import { ask } from "./ask";

export async function renameGroup(conv: number, current: string) {
  const title = (await ask("Tên nhóm mới", current))?.trim();
  if (!title || title === current) return false;
  return rpc("admin_rename_group", { conv, title }).then(() => true, (e) => { tell(e); return false; });
}
export async function deleteGroup(conv: number, name: string) {
  if (!confirm(`Xoá nhóm "${name}"? Toàn bộ tin nhắn và tệp của nhóm sẽ mất với mọi người, không khôi phục được.`)) return false;
  return rpc("admin_delete_group", { conv }).then(() => true, (e) => { tell(e); return false; });
}
