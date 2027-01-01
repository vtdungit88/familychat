// Tự cập nhật bản Windows từ trang phát hành trên GitHub
const { app, powerMonitor } = require("electron");
const { autoUpdater } = require("electron-updater");
const fs = require("fs");
const path = require("path");
const agent = require("./agent");
const notify = require("./notify");

let ready = null, told = false, installing = false;
const install = () => { installing = true; autoUpdater.quitAndInstall(true, true); };

exports.ready = () => ready;
/** Máy đang chống gỡ: cần cha mẹ nhập mật khẩu quản trị để mở khoá thư mục trong lúc cài */
exports.installProtected = () => {
  if (!ready || installing) return;
  agent.protect("update");
  let tries = 0;
  const wait = setInterval(() => {
    const probe = path.join(path.dirname(process.execPath), "update.probe");
    try { fs.writeFileSync(probe, ""); fs.rmSync(probe); clearInterval(wait); install(); }
    catch { if (++tries > 60) clearInterval(wait); }
  }, 2000);
};
exports.start = (win, show, changed) => {
  if (!app.isPackaged) return;
  autoUpdater.on("update-downloaded", (info) => { ready = info.version; changed(); });
  autoUpdater.on("error", (e) => console.log("update", e.message));
  const check = () => { autoUpdater.autoInstallOnAppQuit = !agent.guarded(); autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 20000);
  setInterval(check, 30 * 60000);
  setInterval(() => {
    autoUpdater.autoInstallOnAppQuit = !agent.guarded();
    if (!ready || installing) return;
    if (agent.guarded()) {
      if (!told) { told = true; notify("Có bản cập nhật FamilyChat", "Nhờ người quản lý: bấm chuột phải biểu tượng ở khay, chọn Cập nhật ngay.", show); }
    } else if (!agent.locked() && !win.webContents.isCurrentlyAudible() && (!win.isVisible() || powerMonitor.getSystemIdleTime() > 600)) install();
  }, 60000);
};
