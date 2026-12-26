// preview-snapshot-v1 (26 Dec 2026): starts app/main.js (the local game server) in plain Node with a small
// Electron stand-in. scripts/build-preview.mjs uses it to read what the local browser mode serves: the lobby
// page with the openVaim theme and UI scripts built in, the training list with the added scenarios, and the
// workshop cards. No window and no app data: everything goes to a temporary profile folder.
// Usage: node scripts/preview-server.cjs --port=<n>
"use strict";
const Module = require("module");
const path = require("path");
const fs = require("fs");
const os = require("os");

const noop = () => {};
const tempProfile = process.env.PREVIEW_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), "ov-preview-profile-"));
fs.mkdirSync(path.join(tempProfile, "AimTrainer"), { recursive: true });

const webContents = new Proxy({
  id: 1, send: noop, on: noop, once: noop, reload: noop, stop: noop, focus: noop, isDestroyed: () => true,
  executeJavaScript: () => Promise.resolve(), insertCSS: () => Promise.resolve(""), openDevTools: noop, setZoomFactor: noop,
  setWindowOpenHandler: noop, loadURL: noop, downloadURL: noop, sendInputEvent: noop, isFocused: () => false, getURL: () => "about:blank",
  capturePage: () => Promise.resolve({ toPNG: () => Buffer.alloc(0) }),
  debugger: { attach: noop, detach: noop, on: noop, sendCommand: () => Promise.resolve() },
}, { get(target, prop) { return prop in target ? target[prop] : noop; } });

function BrowserWindow() {
  return {
    webContents, isDestroyed: () => true, isFullScreen: () => false, isMaximized: () => false, isMinimized: () => false,
    isVisible: () => false, on: noop, once: noop, show: noop, hide: noop, focus: noop, close: noop, destroy: noop,
    maximize: noop, unmaximize: noop, setFullScreen: noop, setMenuBarVisibility: noop, setProgressBar: noop,
    setBounds: noop, setAlwaysOnTop: noop, setIcon: noop, setTitle: noop, loadURL: noop, loadFile: noop,
    getBounds: () => ({ x: 0, y: 0, width: 1280, height: 720 }),
  };
}
BrowserWindow.getAllWindows = () => [];
BrowserWindow.fromWebContents = () => null;
BrowserWindow.getFocusedWindow = () => null;
BrowserWindow.getBounds = () => ({ x: 0, y: 0, width: 1280, height: 720 });

const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 }, workAreaSize: { width: 1920, height: 1080 }, scaleFactor: 1, size: { width: 1920, height: 1080 } };
const session = {
  defaultSession: { webRequest: { onBeforeRequest: noop, onHeadersReceived: noop }, clearCache: () => Promise.resolve(), setPermissionRequestHandler: noop, protocol: { handle: noop, registerFileProtocol: noop } },
  fromPartition: () => session.defaultSession,
};
const electron = {
  app: {
    isPackaged: false, name: "openVaim", isReady: true,
    getPath: (name) => name === "userData" ? path.join(tempProfile, "AimTrainer") : name === "appData" ? tempProfile : name === "exe" ? process.execPath : name === "temp" ? os.tmpdir() : path.join(tempProfile, name),
    setPath: noop, // main.js points appData/userData at test-data/; this stand-in keeps everything in its temp profile
    setName: noop, getVersion: () => "0.0.0-preview", getAppPath: () => path.join(__dirname, "..", "app"), getLocale: () => "en-US",
    commandLine: { appendSwitch: noop, appendArgument: noop, hasSwitch: () => false, getSwitchValue: () => "" },
    whenReady: () => Promise.resolve(), requestSingleInstanceLock: () => true, on: noop, once: noop, quit: noop, exit: noop,
    setLoginItemSettings: noop, getLoginItemSettings: () => ({}), setAppUserModelId: noop, disableHardwareAcceleration: noop,
    setAsDefaultProtocolClient: () => true, removeAsDefaultProtocolClient: () => true, isDefaultProtocolClient: () => false,
    dock: { hide: noop, show: noop, setIcon: noop }, focus: noop, relaunch: noop,
  },
  BrowserWindow,
  Menu: { setApplicationMenu: noop, buildFromTemplate: () => ({}), popup: noop },
  dialog: {
    showErrorBox: (title, message) => console.error(`preview-server: ${title}: ${message}`),
    showMessageBox: () => Promise.resolve({ response: 0 }), showMessageBoxSync: () => 0,
    showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }), showSaveDialog: () => Promise.resolve({ canceled: true }),
  },
  ipcMain: { on: noop, once: noop, handle: noop, handleOnce: noop, removeHandler: noop, removeListener: noop, removeAllListeners: noop },
  screen: { getPrimaryDisplay: () => display, getAllDisplays: () => [display], getDisplayMatching: () => display, getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({ x: 0, y: 0 }), on: noop },
  session,
  shell: { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve(""), showItemInFolder: noop },
  Tray: function () { return {}; },
  nativeImage: { createFromPath: () => ({ isEmpty: () => true, resize: () => ({}) }), createEmpty: () => ({}), createFromDataURL: () => ({}) },
  nativeTheme: { on: noop, shouldUseDarkColors: true, themeSource: "dark" },
  powerSaveBlocker: { start: () => 1, stop: noop, isStarted: () => false },
  protocol: { handle: noop, registerFileProtocol: noop, registerBufferProtocol: noop },
  contextBridge: { exposeInMainWorld: noop }, ipcRenderer: { on: noop, send: noop, invoke: () => Promise.resolve(), sendSync: () => null }, webFrame: { setZoomFactor: noop },
  globalShortcut: { register: noop, unregisterAll: noop },
};

const origLoad = Module._load;
Module._load = function (request) {
  if (request === "electron") return electron;
  return origLoad.apply(this, arguments);
};

const portArg = process.argv.find((a) => a.startsWith("--port="));
const port = portArg ? Number(portArg.slice("--port=".length)) : 0;
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error("preview-server: pass --port=<n>");
  process.exit(2);
}
require(path.join(__dirname, "..", "app", "main.js"));

// The server is up when /api/local/account answers (main.js answers it with a fixed offline reply).
let tries = 0;
const timer = setInterval(async () => {
  tries++;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/local/account`);
    if (res.ok) {
      clearInterval(timer);
      console.log(`PREVIEW SERVER READY ${port} ${tempProfile}`);
    }
  } catch {}
  if (tries > 300) {
    clearInterval(timer);
    console.error("preview-server: the local server did not start");
    process.exit(1);
  }
}, 100);
process.stdin.on("end", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
