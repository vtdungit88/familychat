// Tự tải lại khi trang web có bản mới: người dùng chỉ cần tắt đi mở lại, không phải cài hay đăng nhập lại
const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
let stale = false;
let fresh = Date.now(); // vừa mở (hoặc vừa quay lại) mà chưa chạm gì thì tải lại được ngay
let hiddenAt = 0;
let next = "";
for (const e of ["pointerdown", "keydown", "input", "change"]) addEventListener(e, () => { fresh = 0; }, true);

function apply() {
  // không tải lại khi đang gọi, đang gõ dở, đang ghi âm hoặc đang gửi tệp
  const typing = [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")].some((x) => x.value && x.type !== "search");
  if (!stale || typing || document.querySelector(".call, dialog[open], .composer[data-busy]")) return;
  // đang xem dở thì chờ; còn vừa mở lên, đang ẩn hoặc ở trang đăng nhập thì tải lại luôn
  if (!(Date.now() - fresh < 15_000 || document.hidden || !document.hasFocus() || document.querySelector(".login"))) return;
  // máy chủ còn trả trang cũ thì không tải đi tải lại liên tục
  try {
    const [was, at] = (sessionStorage.getItem("fc-reload") ?? "").split(" ");
    if (was === next && Date.now() - Number(at) < 5 * 60_000) return;
    sessionStorage.setItem("fc-reload", `${next} ${Date.now()}`);
  } catch { /* trình duyệt chặn lưu trữ */ }
  location.reload();
}
async function check() {
  if (!current || stale) return apply();
  try {
    const html = await (await fetch(import.meta.env.BASE_URL, { cache: "no-store" })).text();
    const found = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
    stale = !!found && found !== current;
    next = found ?? "";
    apply();
  } catch { /* mất mạng */ }
}
setInterval(check, 5 * 60_000);
void check(); // mở lên là kiểm tra ngay
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30_000) fresh = Date.now(); // mở lại sau khi rời đi
  void check();
});
addEventListener("blur", apply);
