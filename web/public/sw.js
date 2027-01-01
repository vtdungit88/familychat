// Khung ứng dụng ngoại tuyến + thông báo đẩy. Không lưu tin nhắn hay ảnh.
const CACHE = "fc-shell-v5";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add("./"))); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") /* luôn hỏi máy chủ, không dùng trang lưu đệm cũ */ e.respondWith(fetch(e.request.url, { cache: "no-cache" }).catch(() => caches.match("./")));
});
self.addEventListener("push", (e) => {
  const d = e.data?.json() ?? {};
  e.waitUntil((async () => {
    const open = await clients.matchAll({ type: "window" });
    // đang mở trước mặt thì ứng dụng tự báo; riêng iPhone bắt buộc luôn hiện thông báo
    if (!/iPhone|iPad/.test(navigator.userAgent) && open.some((w) => w.focused)) return;
    await self.registration.showNotification(d.title ?? "FamilyChat", {
      body: d.body, tag: d.tag, renotify: !!d.tag, icon: "icon-192.png", badge: "icon-192.png",
      requireInteraction: !!d.call, vibrate: d.call ? [500, 300, 500, 300, 500] : [200],
    });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((w) =>
    w[0] ? w[0].focus() : clients.openWindow(self.registration.scope)));
});
