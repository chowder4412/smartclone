<p align="center">
  <img src="src/assets/smartclone-logo.png" alt="SmartClone" height="64" />
</p>

<h3 align="center">SmartClone Website Copier</h3>
<p align="center">
  An HTTrack-inspired desktop &amp; CLI website cloner with headless Chromium/Playwright rendering, TLS fingerprint spoofing, built-in offline SPA playback, and optional AI assistance.
</p>

<p align="center">
  <a href="https://github.com/chowder4412/smartclone/releases/latest"><strong>Download Latest Release</strong></a> ·
  <a href="https://supabros.org/products"><strong>supabros.org/products</strong></a> ·
  <a href="docs/PRODUCT_PAGE.md"><strong>Product Page Integration</strong></a>
</p>

---

## Downloads

Download the native installer for your operating system from the [GitHub Releases](https://github.com/chowder4412/smartclone/releases/latest) page:

| Platform | Package | Notes |
|---|---|---|
| **Windows (x64)** | `SmartClone-Setup-<version>.exe` | Multi-step NSIS wizard with **Add `smartclone` CLI to PATH** option + auto-updates |
| **Windows (Portable)** | `SmartClone-<version>.exe` | Standalone executable (no installation required) |
| **macOS (Apple Silicon)** | `SmartClone-<version>-arm64.dmg` / `.zip` | Drag-and-drop macOS app bundle |
| **Linux (x64)** | `SmartClone-<version>.AppImage` / `smartclone_<version>_amd64.deb` | Universal AppImage or Debian/Ubuntu `.deb` package |

> **Windows SmartScreen Note:** Unsigned open-source builds may show *"Windows protected your PC"* on first run. Click **More info → Run anyway**, and verify checksums against `SHA256SUMS.txt` if desired.

---

## Key Features

- **Classic 5-Step Desktop Wizard**: Welcome, Project Setup, Mirroring Mode, Live Progress, and Mirror Complete, with a collapsible project tree and 12-tab `Set options...` dialog.
- **Full-Site & Specific-Page Cloning**: Mirror an entire website (`Download web site(s)`) or capture specific URLs with all their assets (`Download specific page(s) + assets`).
- **Smart Auto-Escalation Waterfall**: Starts with fast HTTP (`undici`), automatically escalates to **Python `curl_cffi`** TLS spoofing on bot walls, and falls back to **Pooled Headless Chromium** (Desktop) or **Playwright** (CLI) for React/Vue/Next.js SPAs with lazy-load auto-scroll.
- **100% Offline SPA & Styling Fidelity**: Rewrites HTML/CSS links, strips `crossorigin` & CSP tags for `file://`, extracts `data-src`/`@import` assets, sniffs magic bytes, parses `.xml`/`.xml.gz` sitemaps, and includes a built-in local HTTP preview server (`Browse Mirrored Site` / `--serve`).
- **Optional AI / LLM Assistant**: Supports **Groq**, **OpenRouter**, **Grok (xAI)**, **Google Gemini**, **OpenAI**, and **Anthropic Claude** with live model loading, **Tell AI what to clone**, and **Background Rescue Mode**.
- **Security & Auto-Updates**: Encrypts AI API keys and proxy passwords with OS-level DPAPI (`electron.safeStorage`) and updates automatically via `electron-updater`.

---

## SmartClone CLI

When installing with `SmartClone Setup` on Windows, keep **"Add SmartClone CLI to user PATH (recommended)"** checked (or run `npm link` in this repository). Then run `smartclone` from any terminal:

```powershell
# Show all CLI flags and examples
smartclone --help

# Clone a full website and preview it locally
smartclone https://example.com --name my-site --depth 3 --serve

# Clone only specific pages + their CSS/JS/images
smartclone https://example.com/home https://example.com/about --single-pages --name pages

# Route through a SOCKS5 or HTTP proxy
smartclone https://example.com --proxy socks5://127.0.0.1:1080

# Configure and run a clone using plain English + AI
smartclone --ai-provider groq --ai-key $env:GROQ_API_KEY --ai-prompt "Clone only /docs of https://example.com"
```

### CLI Options

| Flag | Description |
|---|---|
| `-o, --out <dir>` | Base output directory (default: `~/My Web Sites`) |
| `-n, --name <project>` | Project folder name (default: hostname of first URL) |
| `--single-pages` | Clone only the listed URL(s) + their assets |
| `-d, --depth <n>` | Maximum crawl depth (default: `3`) |
| `-c, --connections <n>` | Concurrent workers `1–16` (default: `4`) |
| `--proxy <url>` | HTTP or SOCKS5 proxy (`socks5://host:port`) |
| `--rules <rules>` | Wildcard scan rules (e.g., `"-*.zip +*.png"`) |
| `--no-js` / `--no-tls` / `--no-sitemap` | Disable Playwright JS rendering, Python TLS spoofing, or `sitemap.xml` |
| `--ignore-robots` | Ignore `robots.txt` rules |
| `--ai-provider`, `--ai-key`, `--ai-model`, `--ai-prompt` | Configure optional AI-assisted cloning |
| `--serve` | Launch local HTTP preview server after cloning |

---

## Development & Building

```powershell
npm install
npm run build
npm test
npm run electron:start
```

### Cross-Platform Packaging

```powershell
npm run dist:win     # Windows NSIS installer + portable .exe
npm run dist:mac     # macOS .dmg + .zip (run on macOS or GitHub Actions)
npm run dist:linux   # Linux .AppImage + .deb (run on Linux/WSL or GitHub Actions)
```

For Authenticode signing on Windows, set `CSC_LINK` and `CSC_KEY_PASSWORD` before running `npm run dist:win`.

## License

[MIT](LICENSE) © 2026 [chowder4412](https://github.com/chowder4412)
