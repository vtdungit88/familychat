// Quản lý máy từ xa: ghi thời gian dùng ứng dụng, khoá màn hình, hẹn giờ tắt.
// Luôn công khai: biểu tượng khay ghi rõ máy đang được quản lý.
const { app, BrowserWindow, Notification, dialog, ipcMain, powerMonitor, screen } = require("electron");
const { spawn, execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const API = process.env.FAMILYCHAT_API || "https://zfeltssmgfqdctuskwgj.supabase.co";
const KEY = "sb_publishable_pk03_5fcJdqtcmA2Fu6lpQ_ZuTkk-8j"; // khoá công khai, giống trang web
const win32 = process.platform === "win32";
let cfg = null, current = "", monitor = null, locks = [], reason = "", done = [], quitting = false;
let lastTick = Date.now(), warned = "", consentAt = 0, onChange = () => {};
let alerts = [], guarded = false, offline = false;

const file = () => path.join(app.getPath("userData"), "device.json");
// ghi ra tệp tạm rồi đổi tên, để tắt máy giữa chừng không làm mất cấu hình quản lý
const save = () => { if (cfg) { fs.writeFileSync(file() + ".tmp", JSON.stringify(cfg)); fs.renameSync(file() + ".tmp", file()); } };
const dayOf = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => dayOf(new Date());
const hhmm = () => new Date().toTimeString().slice(0, 5);
const notify = (body) => { if (Notification.isSupported()) new Notification({ title: "FamilyChat", body }).show(); };

/** Bảng cảnh báo lớn, chữ to, có âm thanh, nằm trên mọi cửa sổ kể cả màn hình khoá */
function alarm(title, text) {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const w = new BrowserWindow({
    width: Math.min(960, width), height: Math.min(600, height), center: true, frame: false, alwaysOnTop: true,
    resizable: false, minimizable: false, skipTaskbar: true, backgroundColor: "#c81e1e",
  });
  w.setAlwaysOnTop(true, "screen-saver");
  alerts.push(w);
  w.on("closed", () => { alerts = alerts.filter((x) => x !== w); });
  void w.loadFile(path.join(__dirname, "alert.html"), { query: { title, text } });
  w.focus();
  console.log("ALARM", title, text);
}
const total = () => Object.values(cfg.usage[today()] || {}).reduce((a, b) => a + b, 0);

function power(flag, seconds, note) {
  if (!win32) return console.log(flag === "/r" ? "RESTART" : "SHUTDOWN", seconds);
  execFile("shutdown", ["/a"], () => execFile("shutdown", [flag, "/t", String(seconds), "/c", note]));
}
const cancelShutdown = () => (win32 ? execFile("shutdown", ["/a"], () => {}) : console.log("CANCEL"));

const checkGuard = () => { if (win32) execFile("schtasks", ["/query", "/tn", "FamilyChatGuard"], { windowsHide: true }, (e) => { if (guarded === !!e) { guarded = !e; onChange(); } }); };
/** Bật/tắt chống gỡ: Windows sẽ hỏi mật khẩu quản trị, nên chỉ cha mẹ làm được */
function protect(action) {
  if (!win32) return console.log("PROTECT", action);
  const script = path.join(app.getPath("userData"), "protect.ps1");
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, "protect.ps1")));
  const q = (s) => `"${s}"`;
  const args = `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${q(script)} -Action ${action} -Exe ${q(process.execPath)} -User ${q(process.env.USERDOMAIN + "\\" + process.env.USERNAME)}`;
  execFile("powershell.exe", ["-NoProfile", "-Command", `Start-Process powershell.exe -Verb RunAs -ArgumentList '${args.replace(/'/g, "''")}'`], { windowsHide: true },
    (e) => { if (e) alarm("Chống gỡ", "Chưa đổi được: cần mật khẩu quản trị Windows."); setTimeout(checkGuard, 8000); });
}

/** Lý do phải khoá lúc này, rỗng nghĩa là được dùng */
function why() {
  const p = cfg.policy || {}, now = Date.now();
  if ((cfg.pinUntil || 0) > now || (cfg.grantUntil || 0) > now) return "";
  if (p.locked) return "Người quản lý đã khoá máy này.";
  if (p.allow_from && p.allow_to) {
    const t = hhmm(), a = p.allow_from, b = p.allow_to;
    const inside = a <= b ? t >= a && t < b : t >= a || t < b;
    if (!inside) return `Máy chỉ được dùng từ ${a} đến ${b}.`;
  }
  if (p.daily_limit && total() >= p.daily_limit * 60) return "Đã hết thời gian dùng máy của hôm nay.";
  return "";
}

function setLocked(text) {
  const changed = text !== reason;
  reason = text;
  if (!text) {
    for (const w of locks) if (!w.isDestroyed()) w.destroy();
    if (locks.length) console.log("UNLOCKED");
    locks = [];
    return;
  }
  const displays = screen.getAllDisplays();
  if (locks.length !== displays.length || locks.some((w) => w.isDestroyed())) {
    for (const w of locks) if (!w.isDestroyed()) w.destroy();
    locks = displays.map((d) => {
      const w = new BrowserWindow({
        ...d.bounds, frame: false, kiosk: true, fullscreen: true, alwaysOnTop: true, skipTaskbar: true,
        resizable: false, movable: false, minimizable: false, backgroundColor: "#0a2a66",
        webPreferences: { preload: path.join(__dirname, "lockpre.js") },
      });
      w.setAlwaysOnTop(true, "screen-saver");
      w.on("close", (e) => { if (!quitting) e.preventDefault(); });
      void w.loadFile(path.join(__dirname, "lock.html"));
      return w;
    });
    console.log("LOCKED", text);
  }
  for (const w of locks) {
    if (changed) w.webContents.send("reason", reason);
  }
  hold();
}
/** Giữ màn hình khoá ở trên cùng, bảng cảnh báo nằm trên màn hình khoá */
function hold() {
  if (!reason) return;
  for (const w of locks) if (!w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.moveTop(); }
  const top = alerts.at(-1);
  if (top && !top.isDestroyed()) { top.moveTop(); if (!top.isFocused()) top.focus(); }
  else if (locks[0] && !locks[0].isDestroyed() && !locks.some((w) => !w.isDestroyed() && w.isFocused())) locks[0].focus();
}

function tick() {
  if (!cfg) return;
  const now = Date.now(), passed = Math.min(10, Math.round((now - lastTick) / 1000));
  lastTick = now;
  // không tính khi đang khoá hoặc để máy không quá 5 phút
  if (!reason && current && powerMonitor.getSystemIdleTime() < 300) {
    const day = (cfg.usage[today()] ||= {});
    day[current] = (day[current] || 0) + passed;
    for (const d of Object.keys(cfg.usage).sort().slice(0, -2)) delete cfg.usage[d];
    save();
  }
  const p = cfg.policy || {};
  if (p.off_at && cfg.offDay !== today() && !((cfg.grantUntil || 0) > now)) {
    const [h, m] = p.off_at.split(":").map(Number), d = new Date();
    const late = d.getHours() * 60 + d.getMinutes() - (h * 60 + m);
    if (late >= 0 && late < 10) { cfg.offDay = today(); save(); power("/s", 300, "Đến giờ tắt máy."); alarm("Đến giờ tắt máy", "Máy sẽ tắt sau 5 phút. Hãy lưu bài ngay."); }
  }
  const left = p.daily_limit ? p.daily_limit * 60 - total() : Infinity;
  if (left > 0 && left <= 300 && warned !== today()) { warned = today(); alarm("Sắp hết giờ", "Còn khoảng 5 phút sử dụng máy hôm nay. Hãy lưu bài."); }
  setLocked(why());
}

async function sync(state) {
  if (!cfg) return;
  try {
    const usage = Object.entries(cfg.usage).flatMap(([day, apps]) => Object.entries(apps).map(([a, seconds]) => ({ day, app: a, seconds })));
    const sent = done;
    const r = await fetch(`${API}/rest/v1/rpc/device_sync`, {
      method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ device: cfg.id, secret: cfg.secret, state: state || (offline ? "off" : (reason ? "locked" : "active") + (guarded ? "+p" : "")),
        usage: usage.sort((a, b) => b.seconds - a.seconds).slice(0, 200), done: sent }),
    });
    if (!r.ok || !cfg || state) return;
    const s = await r.json();
    if (s.removed) return remove();
    done = done.filter((i) => !sent.includes(i));
    const { commands, grant_seconds, ...policy } = s;
    if (policy.locked && !cfg.policy?.locked) cfg.pinUntil = 0; // bố mẹ khoá mới thì huỷ lượt mở bằng mã
    cfg.policy = policy;
    cfg.grantUntil = grant_seconds > 0 ? Date.now() + grant_seconds * 1000 : 0;
    if (policy.locked) cfg.grantUntil = 0;
    for (const c of commands || []) {
      if (done.includes(c.id)) continue;
      done.push(c.id);
      if (c.kind === "shutdown" || c.kind === "restart") {
        const restart = c.kind === "restart", seconds = Math.max(30, Number(c.arg) * 60);
        power(restart ? "/r" : "/s", seconds, "Người quản lý đã hẹn giờ. Hãy lưu bài.");
        alarm(restart ? "Sắp khởi động lại" : "Sắp tắt máy", `Máy sẽ ${restart ? "khởi động lại" : "tắt"} sau ${Number(c.arg) ? c.arg + " phút" : "30 giây"}. Hãy lưu bài.`);
      } else if (c.kind === "cancel") { cancelShutdown(); alarm("Đã huỷ", "Người quản lý đã huỷ hẹn giờ tắt máy."); }
      else if (c.kind === "message") alarm("Lời nhắn từ người quản lý", String(c.arg));
    }
    save(); tick();
  } catch { /* mất mạng: giữ quy định đã nhận lần cuối */ }
}

function startMonitor() {
  if (!cfg || monitor) return;
  if (!win32) { current = process.env.FAMILYCHAT_FAKE_APP || ""; return; }
  const script = path.join(app.getPath("userData"), "monitor.ps1");
  fs.writeFileSync(script, "\ufeff" + fs.readFileSync(path.join(__dirname, "monitor.ps1"), "utf8"));
  monitor = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-ParentId", String(process.pid)], { windowsHide: true });
  let buffer = "";
  monitor.stdout.on("data", (d) => {
    const lines = (buffer + d.toString("utf8")).split(/\r?\n/);
    buffer = lines.pop();
    for (const l of lines) if (l.startsWith("app:")) current = l.slice(4).trim().slice(0, 80);
  });
  monitor.on("exit", () => { monitor = null; setTimeout(startMonitor, 10000); });
  monitor.on("error", () => { monitor = null; });
}

function remove() {
  cfg = null; reason = ""; setLocked(""); monitor?.removeAllListeners("exit"); monitor?.kill(); monitor = null;
  fs.rmSync(file(), { force: true });
  notify("Máy này không còn được quản lý.");
  onChange();
}

exports.managed = () => !!cfg;
exports.guarded = () => guarded;
exports.locked = () => !!reason;
exports.protect = protect;
/** Chạy khi đang gỡ cài đặt: báo cho cha mẹ rồi thoát */
exports.reportUninstall = async () => {
  try { cfg = JSON.parse(fs.readFileSync(file(), "utf8")); } catch { return; }
  await sync("uninstall");
};
exports.explain = () => void dialog.showMessageBox({ type: "info", title: "Máy đang được quản lý", buttons: ["Đóng"],
  message: "Người quản lý (bạn, hoặc chủ nhóm được bạn cấp quyền) xem được: tên ứng dụng bạn dùng và thời lượng, máy đang bật hay tắt.\nHọ có thể: khoá máy, hẹn giờ tắt máy, gửi lời nhắn.\nKhông ghi: màn hình, phím gõ, nội dung, trang web đã xem.\nBạn xem được cùng số liệu đó ở mục Máy tính trong FamilyChat." });

exports.start = (trusted, changed) => {
  onChange = changed;
  try { cfg = JSON.parse(fs.readFileSync(file(), "utf8")); } catch { cfg = null; }
  app.on("before-quit", () => { quitting = true; save(); monitor?.kill(); });
  // báo trước khi máy ngủ hoặc tắt để không bị coi là mất kết nối bất thường
  const goingOff = () => { offline = true; save(); void sync("off"); };
  powerMonitor.on("suspend", goingOff);
  powerMonitor.on("resume", () => { offline = false; lastTick = Date.now(); void sync(); });
  exports.sessionEnd = goingOff;
  // hỏi ý người đang ngồi trước máy rồi mới được đưa vào quản lý
  ipcMain.handle("device:consent", async (e) => {
    if (!trusted(e) || cfg) return false;
    const r = await dialog.showMessageBox({ type: "question", title: "Quản lý máy này", buttons: ["Không", "Đồng ý"], defaultId: 0, cancelId: 0,
      message: "Đưa máy tính này vào quản lý từ xa?",
      detail: "Bạn, hoặc chủ nhóm được bạn cấp quyền, sẽ xem được ứng dụng đã dùng và thời lượng, khoá máy, hẹn giờ tắt. Không ghi màn hình, phím gõ hay nội dung. Bạn thu hồi quyền ở mục Máy tính." });
    if (r.response !== 1) return false;
    consentAt = Date.now();
    return true;
  });
  ipcMain.handle("device:enroll", (e, c) => {
    if (!trusted(e) || cfg || Date.now() - consentAt > 60000 || !c?.id || !c?.secret) return false;
    cfg = { id: String(c.id), secret: String(c.secret), usage: {}, policy: {} };
    save(); startMonitor(); onChange(); void sync();
    return true;
  });
  ipcMain.handle("device:id", (e) => (trusted(e) && cfg ? cfg.id : null));
  const fromLock = (e) => locks.some((w) => !w.isDestroyed() && w.webContents === e.sender);
  ipcMain.handle("lock:reason", (e) => (fromLock(e) ? reason : ""));
  let tries = [];
  ipcMain.handle("lock:pin", (e, pin) => {
    if (!fromLock(e) || !cfg) return "Không hợp lệ";
    tries = tries.filter((t) => Date.now() - t < 600000);
    if (tries.length >= 5) return "Nhập sai quá nhiều, thử lại sau 10 phút";
    const hash = crypto.createHash("sha256").update(cfg.id + String(pin)).digest("hex");
    if (!cfg.policy?.pin_hash || hash !== cfg.policy.pin_hash) { tries.push(Date.now()); return "Mã không đúng"; }
    cfg.pinUntil = Date.now() + 30 * 60000; save(); tick();
    return "";
  });
  ipcMain.handle("device:protect", (e) => { if (trusted(e)) protect("on"); });
  startMonitor();
  checkGuard();
  setInterval(tick, 3000);
  setInterval(hold, 500);
  setInterval(() => void sync(), 10000);
  setInterval(checkGuard, 60000);
  tick(); void sync();
};
