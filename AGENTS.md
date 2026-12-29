# SmartClone — Agent & Developer Guide

This file documents the architecture, conventions, git identity, and release workflow for **SmartClone Website Copier** so any AI agent or developer working in this repository has full context.

## 1. Architecture Overview
- **Electron Main Process** (`electron/main.ts`, `electron/preload.ts`):
  - Shows a frameless breathing/heartbeat splash screen (`public/splash.html` + `public/logo.png`) on launch while `mainWindow` loads (`show: false`), then reveals `mainWindow` on `ready-to-show` (~1.8s minimum splash).
  - Runs a built-in local HTTP preview server (`startOrReusePreviewServer` via `shell:openMirroredSite`) so cloned SPAs and `<script type="module">` bundles execute identically to the live web.
  - Manages `BrowserWindowPool` (up to 3 hidden `BrowserWindow`s with `backgroundThrottling: false`, `dom-ready` fallback, and scroll/extraction timeouts). **Do not** attach `webContents.debugger` (`Network.enable`) before `loadURL`, as it hangs on Windows Electron 34.
  - Encrypts AI API keys and proxy passwords via Electron `safeStorage` (`electron/cloner/secretStore.ts`), stripping raw secrets from `.smartclone.json`.
  - Runs `electron-updater` (`autoUpdater`) on packaged builds targeting GitHub Releases (`chowder4412/smartclone`).
- **Cloner Engine** (`electron/cloner/`):
  - `engine.ts`: Concurrent crawler with smart auto-escalation waterfall (Fast HTTP `undici` → Python `curl_cffi` TLS spoofing → Pooled Headless `BrowserWindow`).
  - `rewriter.ts`: HTML/CSS link extraction (`src`, `srcset`, `data-src`, `data-srcset`, `poster`, `og:image`, `@import`, `url(...)`), tracking-param stripping (`normalizeCrawlUrl`), magic-byte sniffing (`sniffContentTypeFromBuffer`), and `[crossorigin]` / CSP stripping for offline `file://` compatibility.
  - `store.ts`: `node:sqlite` (`smartclone.db`) persistent queue, visited set, cache, and `url_map`, with automatic in-memory/JSON fallback.
  - `sitemap.ts`: Concurrent `.xml` and `.xml.gz` sitemap discovery.
  - `aiClient.ts`: Optional API-key-based LLM client for **Groq**, **OpenRouter**, **Grok (xAI)**, **Gemini**, **OpenAI**, and **Claude** (`fetchAiModels`, `testAiConnection`, `planCloneFromPrompt`, `aiDiscoverUrlsAndSummary`).
  - `pythonBridge.ts` + `python/tls_fetcher.py`: Persistent Python `curl_cffi` worker supporting HTTP/HTTPS and SOCKS5 proxies.
- **React UI** (`src/`):
  - HTTrack-inspired 5-step wizard (`App.tsx`), collapsible directory sidebar (`SidebarTree.tsx`), menu bar (`MenuBar.tsx`), URL dialog (`AddUrlModal.tsx`), and 12-tab `Set options...` modal (`OptionsModal.tsx`).
  - Branding assets: `src/assets/smartclone-logo.png` (Welcome screen), `src/assets/smartclone-icon.png` / `build/icon.ico` / `build/icon.png` / `public/icon.png` (app icons).

## 2. Commands & Verification
- **Build**: `npm run build` (`tsc -p tsconfig.node.json && tsc -p tsconfig.json && vite build`)
- **Test**: `npm test` (`vitest run` — covers `electron/cloner/*.test.ts` and `src/App.test.tsx`)
- **Launch App**: `npm run electron:start` (uses `scripts/launch-electron.js` to strip `ELECTRON_RUN_AS_NODE` from IDE terminals)
- **Local Windows Installer**: `npm run dist:win` (outputs to `release/`)

Always run `npm run build` and `npm test` before committing or releasing.

## 3. Git & Push Rules (Important)
- **Remote**: `origin` → `https://github.com/chowder4412/smartclone.git`
- **Branch**: `main`
- **Required Author Identity**: Always commit and push as **`chowder4412`** (never use other local/global identities):
  ```powershell
  git config user.name "chowder4412"
  git config user.email "chowder4412@users.noreply.github.com"
  ```
- **Ignored Paths** (`.gitignore`): `node_modules/`, `dist/`, `dist-electron/`, `release/`, `*.log` — never force-add these.

## 4. Release & Auto-Update Workflow
1. Bump `"version"` in `package.json` (e.g., `1.0.2`).
2. Run `npm run build` and `npm test` to verify all checks pass.
3. Commit and tag with `v*`:
   ```powershell
   git add .
   git commit -m "Release v1.0.2: <summary>"
   git tag v1.0.2
   git push origin main --tags
   ```
4. `.github/workflows/release.yml` automatically builds **Windows**, **macOS**, and **Linux** installers + `latest.yml` and publishes them to GitHub Releases. Installed `v1.0.1+` apps auto-update via `electron-updater`.
