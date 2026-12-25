'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The main process owns the method table (src/shared/api.js) and validates
// every call. The renderer only needs one narrow, frozen bridge.
contextBridge.exposeInMainWorld('lexicon', Object.freeze({
  call: (method, ...args) => ipcRenderer.invoke('lexicon:invoke', method, args),
  openExternal: (url) => ipcRenderer.invoke('lexicon:open-external', url),
}));
