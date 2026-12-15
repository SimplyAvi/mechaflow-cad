const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, nativeImage, ipcMain, dialog, shell } = require('electron');

const appName = process.env.MECHAFLOW_DESKTOP_APP_NAME || 'MechaFlow CAD';
const desktopUrl = process.env.MECHAFLOW_DESKTOP_URL;
const smokeMode = process.env.MECHAFLOW_DESKTOP_SMOKE === '1';
const iconPath = path.resolve(__dirname, '..', 'resources', 'mechaflow-icon.svg');
const appIcon = fs.existsSync(iconPath)
  ? nativeImage.createFromBuffer(
      nativeImage.createFromDataURL(`data:image/svg+xml;base64,${fs.readFileSync(iconPath).toString('base64')}`).toPNG(),
    )
  : nativeImage.createEmpty();

if (!desktopUrl) {
  throw new Error('MECHAFLOW_DESKTOP_URL must point to the local Vite demo URL. Use npm start or npm run desktop:dev.');
}

const desktopOrigin = new URL(desktopUrl).origin;

app.setName(appName);
app.setAppUserModelId('com.mechaflow.cad.local-demo');

if (process.platform === 'darwin' && !appIcon.isEmpty()) {
  app.dock.setIcon(appIcon);
}

app.setAboutPanelOptions({
  applicationName: appName,
  applicationVersion: app.getVersion(),
  copyright: 'MIT licensed open-source MVP demo',
  website: 'https://github.com/SimplyAvi/mechaflow-cad',
});

const isDesktopOrigin = (url) => {
  try {
    return new URL(url).origin === desktopOrigin;
  } catch {
    return false;
  }
};

const createWindow = async () => {
  const window = new BrowserWindow({
    width: 1440,
    height: 980,
    minWidth: 1180,
    minHeight: 760,
    title: appName,
    backgroundColor: '#eef1f4',
    show: !smokeMode,
    autoHideMenuBar: true,
    ...(appIcon.isEmpty() ? {} : { icon: appIcon }),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  const { registerProjectIPC } = await import('./project-ipc.mjs');
  // Smoke validates both workspace routes and the real renderer boundary, but
  // does not open a user project or run filesystem initialization.
  const projectIPC = registerProjectIPC({ ipcMain, dialog, window, projectRoot: smokeMode ? undefined : process.env.MECHAFLOW_PROJECT_ROOT, desktopUrl });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isDesktopOrigin(url)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (!isDesktopOrigin(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  await window.loadURL(desktopUrl);
  if (smokeMode) {
    console.log(`${appName} Electron shell loaded ${desktopUrl}`);
    try {
      await runSmoke(window);
      projectIPC.dispose();
      window.destroy();
      // The launcher owns the child process in smoke mode. Electron's normal
      // quit path can remain alive while the preload/IPC bridge is registered.
      app.exit(0);
    } catch (error) {
      console.error(error.message);
      app.exit(1);
    }
  }
};

const waitForSelector = (window, selector) => window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
  const deadline = Date.now() + 15000;
  const check = () => {
    if (document.querySelector(${JSON.stringify(selector)})) resolve(true);
    else if (Date.now() > deadline) reject(new Error('timed out'));
    else setTimeout(check, 100);
  };
  check();
})`).catch(() => { throw new Error(`Desktop smoke did not find ${selector}`); });

const runSmoke = async (window) => {
  await waitForSelector(window, '.precision-app [role="toolbar"]');
  const viewport = await window.webContents.executeJavaScript(
    "document.querySelector('.precision-error') ? 'unavailable' : 'ready'",
  );
  console.log(`${appName} rendered the 3D workspace (viewport ${viewport})`);
  const cockpit = await window.webContents.executeJavaScript(
    "[...document.querySelectorAll('.precision-app a')].find((link) => link.textContent === 'Classic cockpit').href",
  );
  await window.loadURL(cockpit);
  await waitForSelector(window, '.workspace-topbar');
  console.log(`${appName} rendered the classic cockpit`);
};
app.whenReady().then(createWindow).catch(error => {
  console.error('Desktop startup failed:', error.message);
  app.exit(1);
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
