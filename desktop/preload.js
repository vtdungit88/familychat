const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("familyDesktop", {
  show: () => ipcRenderer.send("show"),
  consent: () => ipcRenderer.invoke("device:consent"),
  enroll: (credentials) => ipcRenderer.invoke("device:enroll", credentials),
  deviceId: () => ipcRenderer.invoke("device:id"),
  protect: () => ipcRenderer.invoke("device:protect"),
});
