'use strict';

const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { Lexicon, localDateKey } = require('./lib/lexicon');
const { createHandlers, dispatch } = require('./shared/api');

const ROOT = path.join(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'lexicon.json');
const ICON_FILE = path.join(ROOT, 'assets', 'icon.png');

let lexicon = null;
let mainWindow = null;
let stateFile = null;
let saveTimer = null;

function readWindowState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeWindowState() {
  if (!mainWindow || mainWindow.isDestroyed() || !stateFile) return;
  try {
    const bounds = mainWindow.getNormalBounds();
    const state = {
      width: bounds.width,
      height: bounds.height,
      maximized: mainWindow.isMaximized(),
    };
    fs.writeFileSync(stateFile, JSON.stringify(state));
  } catch {
    // Window state is a convenience; never let it break the app.
  }
}

function scheduleWindowStateSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeWindowState, 300);
}

function buildMenu() {
  const isDev = !app.isPackaged || process.env.LEXICON_DEV === '1';
  const template = [
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...(isDev ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  if (mainWindow) mainWindow.setMenuBarVisibility(false);
}

function createWindow() {
  const saved = readWindowState();
  const width = Math.min(1700, Math.max(1000, Number(saved.width) || 1280));
  const height = Math.min(1200, Math.max(660, Number(saved.height) || 850));

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    backgroundColor: '#0f1c17',
    title: 'Lexicon — English Dictionary',
    icon: ICON_FILE,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  buildMenu();

  mainWindow.once('ready-to-show', () => {
    if (saved.maximized) mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.on('resize', scheduleWindowStateSave);
  mainWindow.on('maximize', scheduleWindowStateSave);
  mainWindow.on('unmaximize', scheduleWindowStateSave);
  mainWindow.on('close', writeWindowState);
  mainWindow.on('closed', () => { mainWindow = null; });

  // The app is self-contained: block navigation and new windows.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

function registerIpc() {
  const handlers = createHandlers(lexicon, localDateKey);
  ipcMain.handle('lexicon:invoke', (_event, method, args) => dispatch(handlers, method, args));
  ipcMain.handle('lexicon:open-external', async (_event, rawUrl) => {
    let parsed;
    try {
      parsed = new URL(String(rawUrl));
    } catch {
      throw new Error('Invalid link.');
    }
    if (parsed.protocol !== 'https:') throw new Error('Only https links can open from Lexicon.');
    await shell.openExternal(parsed.toString());
    return true;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    try {
      if (process.platform === 'win32') app.setAppUserModelId('com.asnsigma.lexicon');
      stateFile = path.join(app.getPath('userData'), 'window-state.json');
      lexicon = Lexicon.fromFile(DATA_FILE);
      registerIpc();
      createWindow();
    } catch (error) {
      dialog.showErrorBox(
        'Lexicon could not start',
        `The dictionary data could not be loaded.\n\n${error && error.message ? error.message : error}`,
      );
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && lexicon) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
