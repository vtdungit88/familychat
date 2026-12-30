const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("familyDesktop", {
  show: () => ipcRenderer.send("show"),
  notify: (n) => ipcRenderer.send("notify", n),
  onOpen: (fn) => ipcRenderer.on("open-conv", (_e, id) => fn(id)),
  version: () => ipcRenderer.invoke("version"),
  consent: () => ipcRenderer.invoke("device:consent"),
  enroll: (credentials) => ipcRenderer.invoke("device:enroll", credentials),
  deviceId: () => ipcRenderer.invoke("device:id"),
  protect: () => ipcRenderer.invoke("device:protect"),
});
