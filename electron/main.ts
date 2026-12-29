import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fetchAiModels, planCloneFromPrompt, testAiConnection } from './cloner/aiClient';
import { PageRenderer, SmartCloneEngine } from './cloner/engine';
import { SecretStore } from './cloner/secretStore';
import {
  AiOptions,
  AiProvider,
  createDefaultMirrorOptions,
  FileTreeNode,
  ProjectConfig,
} from './cloner/types';

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let activeEngine: SmartCloneEngine | null = null;
let secretStore: SecretStore | null = null;
let previewServer: http.Server | null = null;

function getAppIconPath(): string | undefined {
  const iconFiles =
    process.platform === 'win32'
      ? ['icon.ico', 'icon.png']
      : ['icon.png', 'icon.ico'];
  const candidates: string[] = [];
  for (const file of iconFiles) {
    candidates.push(path.join(process.cwd(), 'build', file));
    candidates.push(path.join(__dirname, '../build', file));
    candidates.push(path.join(__dirname, '../dist', file));
  }
  return candidates.find((p) => fsSync.existsSync(p));
}
let previewServerProjectDir = '';
let previewServerPort = 0;

const PREVIEW_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
};

async function startOrReusePreviewServer(projectDir: string): Promise<number> {
  if (previewServer && previewServerProjectDir === projectDir && previewServerPort > 0) {
    return previewServerPort;
  }

  if (previewServer) {
    previewServer.close();
    previewServer = null;
  }

  // Determine primary domain folder from .smartclone.json if available
  let primaryRoot = projectDir;
  try {
    const rawCfg = await fs.readFile(path.join(projectDir, '.smartclone.json'), 'utf-8');
    const cfg = JSON.parse(rawCfg) as ProjectConfig;
    const firstUrl = cfg.urls?.find((u) => u.trim());
    if (firstUrl) {
      const parsed = new URL(/^https?:\/\//i.test(firstUrl) ? firstUrl : `https://${firstUrl}`);
      const candidate = path.join(projectDir, parsed.hostname);
      if (fsSync.existsSync(candidate)) {
        primaryRoot = candidate;
      }
    }
  } catch {
    // Fallback to projectDir
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
      if (!relPath) relPath = 'index.html';

      const candidates = [
        path.resolve(primaryRoot, relPath),
        path.resolve(projectDir, relPath),
      ];

      let targetFile: string | null = null;
      for (const candidate of candidates) {
        if (!candidate.startsWith(path.resolve(projectDir))) continue;
        if (fsSync.existsSync(candidate)) {
          const stat = fsSync.statSync(candidate);
          if (stat.isDirectory()) {
            const idx = path.join(candidate, 'index.html');
            if (fsSync.existsSync(idx)) {
              targetFile = idx;
              break;
            }
          } else {
            targetFile = candidate;
            break;
          }
        }
      }

      // SPA fallback for extensionless routes
      if (!targetFile && !path.extname(relPath)) {
        const spaFallback = path.join(primaryRoot, 'index.html');
        if (fsSync.existsSync(spaFallback)) {
          targetFile = spaFallback;
        }
      }

      if (!targetFile) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(targetFile).toLowerCase();
      const contentType = PREVIEW_MIME_TYPES[ext] || 'application/octet-stream';
      const data = await fs.readFile(targetFile);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(data);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  previewServer = server;
  previewServerProjectDir = projectDir;
  previewServerPort = addr.port;
  return addr.port;
}

function createWindow() {
  const splashStart = Date.now();
  const isDevServer = Boolean(
    process.env.VITE_DEV_SERVER_URL || (!app.isPackaged && process.env.ELECTRON_DEV === '1')
  );
  const devBaseUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';

  splashWindow = new BrowserWindow({
    width: 420,
    height: 280,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    center: true,
    skipTaskbar: true,
    icon: getAppIconPath(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (isDevServer) {
    splashWindow.loadURL(`${devBaseUrl}/splash.html`).catch(() => {});
  } else {
    splashWindow.loadFile(path.join(__dirname, '../dist/splash.html')).catch(() => {});
  }

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 920,
    minHeight: 600,
    show: false,
    title: 'SmartClone Website Copier',
    icon: getAppIconPath(),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // We render our own clean desktop menu bar inside the React shell (matching the screenshots)
  Menu.setApplicationMenu(null);

  if (isDevServer) {
    mainWindow.loadURL(devBaseUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    const elapsed = Date.now() - splashStart;
    const remaining = Math.max(0, 1800 - elapsed);
    setTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
      }
      splashWindow = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    }, remaining);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function readTreeRecursive(dirPath: string, depth: number): Promise<FileTreeNode[]> {
  if (depth < 0) return [];
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const sorted = entries
      .filter((e) => !e.name.startsWith('$') && e.name !== 'System Volume Information')
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 120);

    const nodes: FileTreeNode[] = [];
    for (const entry of sorted) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: fullPath,
          isDirectory: true,
          children: depth > 0 ? await readTreeRecursive(fullPath, depth - 1) : undefined,
        });
      } else {
        let size: number | undefined;
        try {
          const stat = await fs.stat(fullPath);
          size = stat.size;
        } catch {
          // ignore
        }
        nodes.push({
          name: entry.name,
          path: fullPath,
          isDirectory: false,
          size,
        });
      }
    }
    return nodes;
  } catch {
    return [];
  }
}

class BrowserWindowPool {
  private idle: BrowserWindow[] = [];
  private busy = new Set<BrowserWindow>();
  private waiters: Array<(win: BrowserWindow) => void> = [];
  private maxSize: number;

  constructor(maxSize = 3) {
    this.maxSize = maxSize;
  }

  private createHiddenWindow(): BrowserWindow {
    return new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
  }

  async acquire(): Promise<BrowserWindow> {
    const existing = this.idle.pop();
    if (existing && !existing.isDestroyed()) {
      this.busy.add(existing);
      return existing;
    }

    if (this.busy.size < this.maxSize) {
      const win = this.createHiddenWindow();
      this.busy.add(win);
      return win;
    }

    return new Promise<BrowserWindow>((resolve) => {
      this.waiters.push((win) => {
        this.busy.add(win);
        resolve(win);
      });
    });
  }

  release(win: BrowserWindow): void {
    this.busy.delete(win);
    if (win.isDestroyed()) {
      if (this.waiters.length > 0) {
        const next = this.waiters.shift()!;
        next(this.createHiddenWindow());
      }
      return;
    }

    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(win);
    } else {
      this.idle.push(win);
    }
  }

  destroyAll(): void {
    for (const win of [...this.idle, ...this.busy]) {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
    this.idle = [];
    this.busy.clear();
  }
}

function createBrowserPageRenderer(pool: BrowserWindowPool): PageRenderer {
  return async (targetUrl, config) => {
    const timeoutMs = Math.max(8000, (config.options.flowControl.timeoutSeconds || 30) * 1000);
    const waitMs = Math.max(0, Math.min(15000, config.options.spider.browserWaitMs ?? 1500));
    const renderWin = await pool.acquire();

    try {
      if (config.options.proxy.host.trim()) {
        const host = config.options.proxy.host.trim();
        const port = config.options.proxy.port.trim();
        const scheme = config.options.proxy.protocol === 'socks5' ? 'socks5' : 'http';
        const proxyRules = port
          ? scheme === 'socks5'
            ? `socks5://${host}:${port}`
            : `http=${host}:${port};https=${host}:${port}`
          : scheme === 'socks5'
            ? `socks5://${host}`
            : `http=${host};https=${host}`;
        await renderWin.webContents.session.setProxy({ proxyRules });
      }

      if (config.options.spider.cookiesEnabled && Object.keys(config.cookies).length > 0) {
        for (const [name, value] of Object.entries(config.cookies)) {
          await renderWin.webContents.session.cookies
            .set({ url: targetUrl, name, value })
            .catch(() => {});
        }
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearTimeout(domFallbackTimer);
          resolve();
        };

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          clearTimeout(domFallbackTimer);
          reject(new Error(`Headless render timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        // If DOM is ready, don't let slow third-party analytics/fonts block indefinitely
        let domFallbackTimer: NodeJS.Timeout | undefined;
        renderWin.webContents.once('dom-ready', () => {
          domFallbackTimer = setTimeout(finish, 6000);
        });

        renderWin.webContents.once('did-finish-load', finish);

        renderWin.webContents.once('did-fail-load', (_e, errorCode, errorDescription) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearTimeout(domFallbackTimer);
          reject(new Error(`Load failed (${errorCode}): ${errorDescription}`));
        });

        renderWin
          .loadURL(targetUrl, {
            userAgent: config.options.browserId.userAgent,
            httpReferrer: config.options.browserId.defaultReferer || undefined,
          })
          .catch((err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            clearTimeout(domFallbackTimer);
            reject(err);
          });
      });

      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }

      // Scroll down in steps so lazy-loaded images and sections render (capped at 4s)
      await Promise.race([
        renderWin.webContents
          .executeJavaScript(
            `new Promise((resolve) => {
              const total = Math.min(document.body ? document.body.scrollHeight : 0, 8000);
              let y = 0;
              const step = 1000;
              const tick = () => {
                y += step;
                window.scrollTo(0, y);
                if (y < total) setTimeout(tick, 100);
                else { window.scrollTo(0, 0); setTimeout(resolve, 150); }
              };
              if (total > 0) tick(); else resolve();
            })`,
            true
          )
          .catch(() => {}),
        new Promise<void>((r) => setTimeout(r, 4000)),
      ]);

      const html = (await Promise.race([
        renderWin.webContents.executeJavaScript(
          'document.documentElement ? "<!doctype html>\\n" + document.documentElement.outerHTML : ""',
          true
        ),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error('HTML extraction timed out')), 5000)
        ),
      ])) as string;

      if (!html) return null;
      return {
        html,
        finalUrl: renderWin.webContents.getURL(),
      };
    } finally {
      pool.release(renderWin);
    }
  };
}

function registerIpcHandlers() {
  ipcMain.handle('app:getDefaultBasePath', async () => {
    const winDefault = 'C:\\My Web Sites';
    if (fsSync.existsSync(winDefault)) {
      return winDefault;
    }
    const userDefault = path.join(os.homedir(), 'My Web Sites');
    await fs.mkdir(userDefault, { recursive: true });
    return userDefault;
  });

  ipcMain.handle('fs:readDirectoryTree', async (_, rootPath: string, depth = 2) => {
    return readTreeRecursive(rootPath, depth);
  });

  ipcMain.handle('project:list', async (_, basePath: string) => {
    try {
      const entries = await fs.readdir(basePath, { withFileTypes: true });
      const projects: string[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name === 'hts-cache') continue;
        projects.push(entry.name);
      }
      return projects.sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  });

  ipcMain.handle('project:load', async (_, basePath: string, name: string) => {
    const configPath = path.join(basePath, name, '.smartclone.json');
    try {
      const raw = await fs.readFile(configPath, 'utf-8');
      const parsed = JSON.parse(raw) as ProjectConfig;
      return secretStore ? await secretStore.hydrateSecrets(parsed) : parsed;
    } catch {
      const defaults = createDefaultMirrorOptions();
      const baseCfg: ProjectConfig = {
        name,
        category: '',
        basePath,
        action: 'update',
        urls: [],
        urlListFile: '',
        cookies: {},
        options: defaults,
      };
      return secretStore ? await secretStore.hydrateSecrets(baseCfg) : baseCfg;
    }
  });

  ipcMain.handle('project:save', async (_, config: ProjectConfig) => {
    if (!config.name.trim()) return;
    const projectDir = path.join(config.basePath, config.name.trim());
    await fs.mkdir(projectDir, { recursive: true });
    const configPath = path.join(projectDir, '.smartclone.json');
    const safeConfig = secretStore ? await secretStore.saveAndStripSecrets(config) : config;
    const payload: ProjectConfig = {
      ...safeConfig,
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(configPath, JSON.stringify(payload, null, 2), 'utf-8');
  });

  ipcMain.handle('dialog:pickDirectory', async (_, defaultPath?: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickUrlListFile', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'Text files', extensions: ['txt'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const filePath = res.filePaths[0];
    const content = await fs.readFile(filePath, 'utf-8');
    const urls = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    return { filePath, urls };
  });

  ipcMain.handle('shell:openInExplorer', async (_, targetPath: string) => {
    await shell.openPath(targetPath);
  });

  ipcMain.handle('shell:openMirroredSite', async (_, projectDir: string) => {
    const indexPath = path.join(projectDir, 'index.html');
    if (fsSync.existsSync(indexPath) || fsSync.existsSync(path.join(projectDir, '.smartclone.json'))) {
      const port = await startOrReusePreviewServer(projectDir);
      await shell.openExternal(`http://127.0.0.1:${port}/`);
      return true;
    }
    await shell.openPath(projectDir);
    return false;
  });

  ipcMain.handle('auth:loginWithBrowser', async (_, targetUrl: string) => {
    const normalized = /^https?:\/\//i.test(targetUrl.trim())
      ? targetUrl.trim()
      : `https://${targetUrl.trim() || 'example.com'}`;

    const authWin = new BrowserWindow({
      width: 980,
      height: 700,
      parent: mainWindow || undefined,
      modal: false,
      title: `SmartClone Browser Login — ${normalized} (Close window when finished)`,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });

    await authWin.loadURL(normalized).catch(() => {});

    return new Promise<Record<string, string>>((resolve) => {
      authWin.on('closed', async () => {
        try {
          const parsed = new URL(normalized);
          const cookies = await authWin.webContents.session.cookies.get({
            domain: parsed.hostname,
          });
          const cookieMap: Record<string, string> = {};
          for (const c of cookies) {
            cookieMap[c.name] = c.value;
          }
          resolve(cookieMap);
        } catch {
          resolve({});
        }
      });
    });
  });

  ipcMain.handle('ai:testConnection', async (_, ai: AiOptions) => {
    return testAiConnection(ai);
  });

  ipcMain.handle('ai:fetchModels', async (_, provider: AiProvider, apiKey: string) => {
    return fetchAiModels(provider, apiKey);
  });

  ipcMain.handle(
    'ai:planClone',
    async (_, ai: AiOptions, prompt: string, existingUrls: string[]) => {
      return planCloneFromPrompt(ai, prompt, existingUrls);
    }
  );

  ipcMain.handle('mirror:start', async (_, config: ProjectConfig) => {
    if (activeEngine) {
      activeEngine.stop();
    }

    const projectDir = path.join(config.basePath, config.name.trim());
    await fs.mkdir(projectDir, { recursive: true });
    const safeConfig = secretStore ? await secretStore.saveAndStripSecrets(config) : config;
    await fs.writeFile(
      path.join(projectDir, '.smartclone.json'),
      JSON.stringify({ ...safeConfig, updatedAt: new Date().toISOString() }, null, 2),
      'utf-8'
    );

    const pool = new BrowserWindowPool(
      Math.max(1, Math.min(3, config.options.flowControl.connections || 2))
    );

    activeEngine = new SmartCloneEngine(
      config,
      (progress) => {
        mainWindow?.webContents.send('mirror:progress', progress);
      },
      (entry) => {
        mainWindow?.webContents.send('mirror:log', entry);
      },
      createBrowserPageRenderer(pool)
    );

    try {
      return await activeEngine.run();
    } finally {
      pool.destroyAll();
    }
  });

  ipcMain.handle('mirror:pause', async () => {
    activeEngine?.pause();
  });

  ipcMain.handle('mirror:resume', async () => {
    activeEngine?.resume();
  });

  ipcMain.handle('mirror:stop', async () => {
    activeEngine?.stop();
  });

  ipcMain.handle('app:checkForUpdates', async () => {
    if (!app.isPackaged) {
      return {
        status: 'dev',
        message: 'Auto-update check is active in packaged builds (SmartClone Setup.exe).',
      };
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      const latest = result?.updateInfo?.version;
      if (latest && latest !== app.getVersion()) {
        return {
          status: 'available',
          message: `Update v${latest} available — downloading in background.`,
        };
      }
      return {
        status: 'up-to-date',
        message: `SmartClone v${app.getVersion()} is up to date.`,
      };
    } catch (err) {
      return {
        status: 'error',
        message: `Update check failed: ${(err as Error).message}`,
      };
    }
  });

  ipcMain.handle('app:exit', () => {
    activeEngine?.stop();
    app.quit();
  });
}

app.whenReady().then(() => {
  secretStore = new SecretStore(app.getPath('userData'), safeStorage);
  registerIpcHandlers();
  createWindow();

  if (app.isPackaged) {
    autoUpdater.on('update-downloaded', async (info) => {
      const choice = await dialog.showMessageBox({
        type: 'info',
        buttons: ['Restart & Install', 'Later'],
        defaultId: 0,
        title: 'SmartClone Update Ready',
        message: `SmartClone v${info.version} has been downloaded. Restart now to install?`,
      });
      if (choice.response === 0) {
        autoUpdater.quitAndInstall();
      }
    });
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  activeEngine?.stop();
  previewServer?.close();
  if (process.platform !== 'darwin') app.quit();
});
