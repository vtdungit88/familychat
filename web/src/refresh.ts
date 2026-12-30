// Tự tải lại khi trang web có bản mới (ứng dụng ẩn dưới khay không tự tải lại)
const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
let stale = false;

function apply() {
  // không tải lại khi đang gọi, đang gõ dở hoặc người dùng đang xem
  const typing = [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")].some((x) => x.value && x.type !== "search");
  if (stale && !typing && !document.querySelector(".call, dialog[open]") && (document.hidden || !document.hasFocus())) location.reload();
}
async function check() {
  if (!current || stale) return apply();
  try {
    const html = await (await fetch(import.meta.env.BASE_URL, { cache: "no-store" })).text();
    const next = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
    stale = !!next && next !== current;
    apply();
  } catch { /* mất mạng */ }
}
setInterval(check, 5 * 60_000);
document.addEventListener("visibilitychange", apply);
window.addEventListener("blur", apply);
