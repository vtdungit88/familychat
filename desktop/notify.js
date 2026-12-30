// Bảng tin nhắn mới ở góc phải màn hình: không phụ thuộc cài đặt thông báo của Windows
const { BrowserWindow, screen } = require("electron");
const path = require("path");
let popup = null, timer = null;

module.exports = function notify(title, body, onClick) {
  if (popup && !popup.isDestroyed()) popup.destroy();
  clearTimeout(timer);
  const area = screen.getPrimaryDisplay().workArea, width = 380, height = 110;
  const w = (popup = new BrowserWindow({
    width, height, x: area.x + area.width - width - 12, y: area.y + area.height - height - 12,
    frame: false, resizable: false, movable: false, minimizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
  }));
  w.once("ready-to-show", () => w.showInactive()); // không cướp con trỏ đang gõ
  w.webContents.on("will-navigate", (e) => { e.preventDefault(); w.destroy(); onClick(); });
  void w.loadFile(path.join(__dirname, "popup.html"), { query: { title: String(title).slice(0, 80), body: String(body).slice(0, 160) } });
  timer = setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 9000);
  console.log("POPUP", title, body);
};
