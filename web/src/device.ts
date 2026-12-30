// Cài vào màn hình chính, thông báo đẩy và âm báo
import { sb, rpc } from "./api";

const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const inAppBrowser = /Zalo|FBAN|FBAV|Instagram|Line\//i.test(ua);
export const isDesktopApp = /Electron\//.test(ua);
export const isWindows = /Windows/.test(ua);
export const desktopDownload = "https://github.com/vtdungit88/familychat/releases/download/desktop/FamilyChat-Setup.exe";
export const showWindow = () => (window as any).familyDesktop?.show();
export const installed = () => isDesktopApp || matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

let prompt: any = null;
const listeners = new Set<() => void>();
export const onInstallChange = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn); };
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); prompt = e; listeners.forEach((f) => f()); });
window.addEventListener("appinstalled", () => { prompt = null; listeners.forEach((f) => f()); });

export async function install() {
  if (inAppBrowser) return alert("Bạn đang mở trong Zalo hoặc ứng dụng khác nên chưa cài được.\nHãy bấm dấu ⋮ hoặc ⋯ và chọn \"Mở bằng trình duyệt\" (Chrome trên Android, Safari trên iPhone).");
  if (prompt) { await prompt.prompt(); prompt = null; listeners.forEach((f) => f()); return; }
  alert(isIOS ? "iPhone chưa nhận được thông báo nếu chưa làm bước này.\n\nTrong Safari:\n1. Bấm nút ⋯ hoặc nút menu cạnh thanh địa chỉ, chọn Chia sẻ (nếu đã thấy nút Chia sẻ thì bấm luôn)\n2. Kéo xuống, chọn \"Thêm vào MH chính\", bấm Thêm\n3. Ra màn hình chính, mở FamilyChat từ biểu tượng mới\n4. Đăng nhập lại và bấm \"Cho phép\" thông báo"
    : "Mở menu ⋮ của trình duyệt Chrome hoặc Edge, chọn \"Cài đặt ứng dụng\" hoặc \"Thêm vào màn hình chính\".");
}

export const pushSupported = () => !isDesktopApp && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** Đăng ký thiết bị này nhận thông báo. ask=true chỉ gọi từ một lần bấm nút */
export async function enablePush(ask: boolean) {
  if (!pushSupported()) {
    if (ask) throw new Error(isIOS ? "Trên iPhone: hãy thêm FamilyChat vào màn hình chính, mở từ biểu tượng đó rồi bật thông báo (cần iOS 16.4 trở lên)." : "Trình duyệt này không hỗ trợ thông báo.");
    return false;
  }
  if (ask && (await Notification.requestPermission()) !== "granted")
    throw new Error("Thông báo đang bị chặn. Hãy vào cài đặt trình duyệt hoặc điện thoại, cho phép thông báo cho FamilyChat.");
  if (Notification.permission !== "granted") return false;
  const key = await rpc<string>("push_key");
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await rpc("save_push", { sub: sub.toJSON() });
  return true;
}
/** Đăng xuất: thiết bị thôi nhận thông báo của tài khoản này */
export async function disablePush() {
  if (!pushSupported()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await sb.rpc("delete_push", { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

let audio: AudioContext | null = isDesktopApp ? new AudioContext() : null;
// trình duyệt chỉ cho phát tiếng sau lần chạm đầu tiên
addEventListener("pointerdown", () => { audio ??= new AudioContext(); void audio.resume(); });
function tone(freq: number, at: number, length: number) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
  o.frequency.value = freq; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + length);
}
export const beep = () => { tone(880, 0, 0.15); tone(1175, 0.16, 0.2); };
/** Chuông cuộc gọi, trả về hàm tắt chuông */
export function ring() {
  const once = () => { [0, 0.25, 0.5].forEach((t) => { tone(988, t, 0.2); tone(784, t + 0.12, 0.2); }); navigator.vibrate?.([500, 300, 500]); };
  once();
  const id = window.setInterval(once, 2000);
  return () => { clearInterval(id); navigator.vibrate?.(0); };
}
