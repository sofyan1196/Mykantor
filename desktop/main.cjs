const { app, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');

function resolveAppUrl() {
  if (process.env.KANTOR_RELAY_URL) {
    return process.env.KANTOR_RELAY_URL;
  }
  try {
    const cfgPath = path.join(__dirname, 'config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (cfg && typeof cfg.serverUrl === 'string' && cfg.serverUrl.trim()) {
        return cfg.serverUrl.trim();
      }
    }
  } catch {
    // Fallback below
  }
  return 'http://localhost:3000';
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'KantorRelay Desktop',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.loadURL(resolveAppUrl());
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
