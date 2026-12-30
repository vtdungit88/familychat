const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("lock", {
  reason: () => ipcRenderer.invoke("lock:reason"),
  onReason: (fn) => ipcRenderer.on("reason", (_e, text) => fn(text)),
  pin: (pin) => ipcRenderer.invoke("lock:pin", pin),
  off: () => ipcRenderer.send("lock:off"),
});
