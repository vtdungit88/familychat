const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("familyDesktop", { show: () => ipcRenderer.send("show") });
