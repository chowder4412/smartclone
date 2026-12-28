# SmartClone Website Copier

SmartClone is an HTTrack-inspired desktop website cloner built with **Electron**, **React**, **TypeScript**, and a concurrent Node.js + Chromium + Python (`curl_cffi`) engine.

## Features
- **Classic 5-Step Wizard UI**: Welcome, Project Setup, Mirroring Mode, Live Progress, and Mirror Complete, with a collapsible project/file sidebar and 12-tab `Set options...` dialog.
- **Full-Site & Specific-Page Cloning**: Clone an entire website (`Download web site(s)`) or specific URLs with their assets (`Download specific page(s) + assets`).
- **Modern SPA & Anti-Bot Support**:
  - Pooled headless Chromium `BrowserWindow` rendering with lazy-load auto-scroll.
  - Python `curl_cffi` TLS fingerprint spoofing (`python/tls_fetcher.py`).
  - Smart auto-escalation waterfall (Fast HTTP → TLS Spoofing → Headless Browser).
- **Offline Fidelity**: Relative HTML/CSS link rewriting, `crossorigin` stripping for `file://`, `data-src`/`@import` asset discovery, `.xml`/`.xml.gz` sitemaps, magic-byte sniffing, SQLite queue/cache/URL mapping, and a built-in local HTTP preview server (`Browse Mirrored Site`).
- **Security**: AI API keys and proxy passwords are encrypted via Electron `safeStorage` (Windows DPAPI) and stripped from `.smartclone.json`.
- **Optional AI / LLM Assistant**: Supports **Groq**, **OpenRouter**, **Grok (xAI)**, **Google Gemini**, **OpenAI**, and **Anthropic Claude** with live model loading, **Tell AI what to clone**, and **Background Rescue Mode**.

## Development & Packaging
```powershell
npm install
npm run build
npm test
npm run electron:start
```

### Windows Installer & Code Signing
```powershell
# Unsigned NSIS installer + portable exe in release/
npm run dist:win

# Optional: set CSC_LINK and CSC_KEY_PASSWORD before running dist:win to Authenticode-sign the .exe
$env:CSC_LINK = "C:\path\to\certificate.pfx"
$env:CSC_KEY_PASSWORD = "your-password"
npm run dist:win
```
