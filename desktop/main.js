// Bản cài trên máy tính: mở FamilyChat trong cửa sổ riêng, bấm X thì thu xuống khay và vẫn nhận tin, cuộc gọi
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, session, Notification, desktopCapturer } = require("electron");
const path = require("path");
const fs = require("fs");
const agent = require("./agent");
const notify = require("./notify");
const updates = require("./update");

const APP_URL = process.env.FAMILYCHAT_URL || "https://vtdungit88.github.io/familychat/";
const ORIGIN = new URL(APP_URL).origin;
let win = null, tray = null, quitting = false;

app.setAppUserModelId("vn.familychat.desktop");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required"); // để đổ chuông được khi đang ẩn

const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
const openExternal = (url) => { if (/^https?:\/\//i.test(url)) void shell.openExternal(url); };
const autoStart = () => app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin;
const setAutoStart = (on) => app.setLoginItemSettings({ openAtLogin: on, args: ["--hidden"] });

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 380, minHeight: 560, show: !process.argv.includes("--hidden"),
    icon: path.join(__dirname, "icon-192.png"), autoHideMenuBar: true, title: "FamilyChat",
    webPreferences: { preload: path.join(__dirname, "preload.js"), backgroundThrottling: false },
  });
  win.removeMenu();
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault(); win.hide();
    const mark = path.join(app.getPath("userData"), "tray-hint");
    if (!fs.existsSync(mark) && Notification.isSupported()) {
      fs.writeFileSync(mark, "1");
      new Notification({ title: "FamilyChat vẫn đang chạy", body: "Bấm biểu tượng ở khay hệ thống để mở lại, chuột phải để thoát." }).show();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (new URL(url).origin !== ORIGIN) { e.preventDefault(); openExternal(url); } });
  // mất mạng lúc khởi động thì thử lại
  win.webContents.on("did-fail-load", (_e, code, _d, _u, isMain) => { if (isMain && code !== -3) setTimeout(() => win.loadURL(APP_URL), 5000); });
  void win.loadURL(APP_URL);
}

if (process.argv.includes("--report-uninstall")) {
  app.whenReady().then(agent.reportUninstall).finally(() => app.exit(0));
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  // tác vụ canh gác mở lại mỗi phút với --hidden: đang chạy rồi thì không bật cửa sổ lên
  app.on("second-instance", (_e, argv) => { if (!argv.includes("--hidden")) show(); });
  app.on("before-quit", () => { quitting = true; });
  app.whenReady().then(() => {
    // chỉ trang FamilyChat được dùng micro, camera, thông báo
    const allowed = ["media", "notifications", "geolocation", "clipboard-sanitized-write", "display-capture"];
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) =>
      done(allowed.includes(permission) && new URL(details.requestingUrl || wc.getURL()).origin === ORIGIN));
    // nút "Chụp màn hình": chỉ trang FamilyChat, và trang luôn cho xem trước rồi mới gửi
    session.defaultSession.setDisplayMediaRequestHandler((request, done) => {
      if (new URL(request.securityOrigin).origin !== ORIGIN || !request.userGesture) return done({});
      desktopCapturer.getSources({ types: ["screen"] }).then((s) => done(s[0] ? { video: s[0] } : {}), () => done({}));
    });
    const first = path.join(app.getPath("userData"), "installed");
    if (app.isPackaged && !fs.existsSync(first)) { setAutoStart(true); fs.writeFileSync(first, "1"); }
    createWindow();
    tray = new Tray(path.join(__dirname, "icon-32.png"));
    tray.setToolTip("FamilyChat");
    const trusted = (e) => e.sender === win.webContents && new URL(e.senderFrame.url).origin === ORIGIN;
    const update = () => (!updates.ready() ? [] : agent.guarded()
      ? [{ label: `Cập nhật ngay bản ${updates.ready()} (cần mật khẩu quản trị)`, click: updates.installProtected }]
      : [{ label: `Sẽ tự cài bản ${updates.ready()} khi máy rảnh`, enabled: false }]);
    const menu = () => Menu.buildFromTemplate(agent.managed() ? [
      ...update(),
      { label: "Mở FamilyChat", click: show },
      { label: "Máy này đang được quản lý", enabled: false },
      { label: "Xem đang ghi lại những gì", click: agent.explain },
      { type: "separator" },
      agent.guarded() ? { label: "Tắt chống gỡ (cần mật khẩu quản trị)", click: () => agent.protect("off") }
        : { label: "Bật chống gỡ (cần mật khẩu quản trị)", click: () => agent.protect("on") },
    ] : [
      { label: "Mở FamilyChat", click: show },
      ...update(),
      ...(agent.guarded() ? [{ label: "Tắt chống gỡ (cần mật khẩu quản trị)", click: () => agent.protect("off") }] : []),
      { label: "Tự chạy khi bật máy", type: "checkbox", checked: autoStart(), click: (item) => { setAutoStart(item.checked); tray.setContextMenu(menu()); } },
      { type: "separator" },
      { label: "Thoát", click: () => app.quit() },
    ]);
    const refresh = () => {
      if (agent.managed() && app.isPackaged) setAutoStart(true);
      tray.setContextMenu(menu());
    };
    agent.start(trusted, refresh);
    win.on("session-end", () => agent.sessionEnd());
    refresh();
    updates.start(win, show, refresh);
    ipcMain.on("notify", (e, n) => {
      if (trusted(e)) notify(n?.title, n?.body, () => { show(); win.webContents.send("open-conv", Number(n?.conv)); });
    });
    ipcMain.handle("version", () => app.getVersion());
    tray.on("click", show);
    win.on("page-title-updated", (_e, title) => tray.setToolTip(agent.managed() ? `${title} · đang được quản lý` : title));
    ipcMain.on("show", (e) => { if (e.sender === win.webContents) show(); });
  });
}
