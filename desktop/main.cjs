const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, nativeImage, ipcMain, dialog, shell } = require('electron');
const { identifyStoreSearches } = require('./request-identity.cjs');

const appName = process.env.MECHAFLOW_DESKTOP_APP_NAME || 'MechaFlow CAD';
// `npm start` hands the shell the address of its dev server. An installed app has none and
// serves its own built page, so the address is settled once the app is ready.
let desktopUrl = process.env.MECHAFLOW_DESKTOP_URL;
const packaged = !desktopUrl && app.isPackaged;
let desktopOrigin = desktopUrl ? new URL(desktopUrl).origin : undefined;
let runtime;
// app.exit skips will-quit, so every exit that can follow the runtime's start goes through here.
const exitApp = async code => {
  await runtime?.stop();
  app.exit(code);
};
const smokeMode = process.env.MECHAFLOW_DESKTOP_SMOKE === '1';
const iconPath = path.resolve(__dirname, '..', 'resources', 'mechaflow-icon.svg');
const appIcon = fs.existsSync(iconPath)
  ? nativeImage.createFromBuffer(
      nativeImage.createFromDataURL(`data:image/svg+xml;base64,${fs.readFileSync(iconPath).toString('base64')}`).toPNG(),
    )
  : nativeImage.createEmpty();

if (!desktopUrl && !packaged) {
  throw new Error('MECHAFLOW_DESKTOP_URL must point to the local Vite demo URL. Use npm start or npm run desktop:dev.');
}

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

// The folder the user last chose, kept beside Electron's other settings.
const settingsPath = () => path.join(app.getPath('userData'), 'workspace.json');
const rememberedWorkspace = () => {
  try {
    const { root } = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    return typeof root === 'string' && path.isAbsolute(root) ? root : undefined;
  } catch {
    return undefined;
  }
};
const rememberWorkspace = (root) => {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify({ root }));
  } catch (error) {
    console.warn('The chosen workspace folder will not be reopened next launch:', error.message);
  }
};
/** The app's own folder, used whenever no other is chosen and whenever the chosen one
 * cannot be written to. It is in Documents: independent of where the app is installed,
 * and where the user can find, open and back up their work. A launcher or a test can
 * put it elsewhere with MECHAFLOW_DEFAULT_WORKSPACE_ROOT. */
const dedicatedFolder = () => process.env.MECHAFLOW_DEFAULT_WORKSPACE_ROOT
  || (smokeMode && process.env.MECHAFLOW_WORKSPACE_ROOT)
  || path.join(app.getPath('documents'), 'MechaFlow');

const createWindow = async () => {
  if (packaged && !runtime) {
    try {
      const { startPackagedRuntime } = await import('./packaged-runtime.mjs');
      // The app's own files: the folder holding desktop/, scripts/ and dist-app/.
      runtime = await startPackagedRuntime({ appRoot: path.resolve(__dirname, '..') });
    } catch (error) {
      console.error(error.message);
      if (!smokeMode) dialog.showErrorBox(`${appName} cannot start`, error.message);
      return exitApp(1);
    }
    desktopUrl = runtime.url;
    desktopOrigin = new URL(desktopUrl).origin;
  }
  const { prepareDedicatedFolder, startingFolder } = await import('./workspace-folder.mjs');
  let dedicatedRoot;
  try {
    dedicatedRoot = await prepareDedicatedFolder(dedicatedFolder());
  } catch (error) {
    console.error(error.message, error.cause?.code ?? '');
    if (!smokeMode) dialog.showErrorBox(`${appName} cannot start`, error.message);
    return exitApp(1);
  }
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

  identifyStoreSearches(window.webContents.session);
  const { registerProjectIPC } = await import('./project-ipc.mjs');
  // Smoke opens only the throwaway workspace its launcher made, never a user's.
  const root = smokeMode ? process.env.MECHAFLOW_WORKSPACE_ROOT : startingFolder(process.env, rememberedWorkspace());
  const projectIPC = registerProjectIPC({ ipcMain, dialog, window, workspaceRoot: root, dedicatedRoot, desktopUrl, onWorkspaceChosen: rememberWorkspace, trashItem: target => shell.trashItem(target) });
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

  // In the installed app the page must reach the API built into it; otherwise the cockpit
  // quietly shows its bundled data instead, so smoke counts the API's answers.
  const apiAnswers = [];
  if (runtime && smokeMode) {
    window.webContents.session.webRequest.onCompleted({ urls: [`${runtime.apiUrl}/api/*`] }, details => apiAnswers.push(details.statusCode));
  }
  await window.loadURL(desktopUrl);
  if (smokeMode) {
    console.log(`${appName} Electron shell loaded ${desktopUrl}`);
    try {
      await require('./smoke.cjs')(window, appName, { packaged });
      if (runtime && !apiAnswers.includes(200)) {
        throw new Error(`Desktop smoke did not find the page reaching the built-in API (answers: ${JSON.stringify(apiAnswers)}).`);
      }
      if (runtime) console.log(`${appName} reached its built-in API`);
      projectIPC.dispose();
      window.destroy();
      // The launcher owns the child process in smoke mode. Electron's normal
      // quit path can remain alive while the preload/IPC bridge is registered.
      await exitApp(0);
    } catch (error) {
      console.error(error.message);
      await exitApp(1);
    }
  }
};

app.whenReady().then(createWindow).catch(error => {
  console.error('Desktop startup failed:', error.message);
  exitApp(1);
});

app.on('will-quit', () => { runtime?.stop(); });

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
