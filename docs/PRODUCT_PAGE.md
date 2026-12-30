# SmartClone — `supabros.org/products` Integration Guide

Use the copy, asset mapping, and OS-detecting download widget below to list **SmartClone** on **https://supabros.org/products**.

---

## 1. Product Copy & Metadata

- **Product Name**: SmartClone Website Copier
- **Tagline**: Clone full websites, single pages, and modern JavaScript SPAs for offline browsing and local playback.
- **Supported Platforms**: Windows (x64), macOS (Apple Silicon), Linux (x64)
- **License**: MIT (Free & Open Source)
- **Repository**: `https://github.com/chowder4412/smartclone`
- **Releases API**: `https://api.github.com/repos/chowder4412/smartclone/releases/latest`

### Highlights for Product Cards
1. **Desktop App + Bundled CLI**: Classic wizard UI with a breathing splash screen, plus an optional `Add SmartClone CLI to PATH` step during Windows setup.
2. **Modern SPA & Anti-Bot Engine**: Combines fast HTTP, Python `curl_cffi` TLS spoofing, and headless Chromium/Playwright rendering.
3. **100% Offline Playback**: Built-in local HTTP server (`Browse Mirrored Site` / `smartclone --serve`) so React/Vue/Next.js animations and routing work identically offline.
4. **Optional AI Planning**: Supports Groq, OpenRouter, Grok, Gemini, OpenAI, and Claude via encrypted API keys.

---

## 2. Drop-In OS-Detecting Download Widget (HTML + JS)

Paste this snippet into your `supabros.org/products` page. It detects the visitor's OS (`Windows`, `macOS`, or `Linux`), fetches the latest release from GitHub, highlights the primary download button for their device, and lists all other platform installers below.

```html
<div id="smartclone-download-card" style="max-width:560px;padding:24px;border:1px solid #d6dce5;border-radius:12px;font-family:system-ui,sans-serif;background:#fff;">
  <h2 style="margin:0 0 8px;">SmartClone Website Copier</h2>
  <p style="margin:0 0 16px;color:#526075;">Clone websites, SPAs, and single pages for offline viewing — Desktop App + CLI.</p>

  <a id="sc-primary-btn" href="https://github.com/chowder4412/smartclone/releases/latest"
     style="display:inline-block;padding:12px 20px;background:#0d9488;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">
    Download SmartClone
  </a>
  <div id="sc-version-info" style="margin-top:8px;font-size:13px;color:#64748b;">Detecting your operating system...</div>

  <div id="sc-other-platforms" style="margin-top:16px;padding-top:14px;border-top:1px solid #e2e8f0;font-size:13px;color:#475569;"></div>
</div>

<script>
(async function initSmartCloneDownloads() {
  const ua = navigator.userAgent.toLowerCase();
  const os = ua.includes('win') ? 'windows' : ua.includes('mac') ? 'macos' : ua.includes('linux') ? 'linux' : 'other';

  const btn = document.getElementById('sc-primary-btn');
  const info = document.getElementById('sc-version-info');
  const others = document.getElementById('sc-other-platforms');

  try {
    const res = await fetch('https://api.github.com/repos/chowder4412/smartclone/releases/latest');
    const release = await res.json();
    const assets = release.assets || [];

    const pick = (ext) => assets.find((a) => a.name.endsWith(ext) && !a.name.endsWith('.blockmap'));
    const winSetup = assets.find((a) => a.name.includes('Setup') && a.name.endsWith('.exe'));
    const macDmg = pick('.dmg');
    const linuxAppImage = pick('.AppImage');
    const linuxDeb = pick('.deb');

    const map = {
      windows: { label: `Download for Windows (${release.tag_name})`, asset: winSetup },
      macos: { label: `Download for macOS (${release.tag_name})`, asset: macDmg },
      linux: { label: `Download for Linux AppImage (${release.tag_name})`, asset: linuxAppImage || linuxDeb },
    };

    const chosen = map[os];
    if (chosen && chosen.asset) {
      btn.href = chosen.asset.browser_download_url;
      btn.textContent = chosen.label;
      info.textContent = `${chosen.asset.name} • ${(chosen.asset.size / (1024 * 1024)).toFixed(1)} MB`;
    } else {
      info.textContent = `Latest release: ${release.tag_name}`;
    }

    const links = [
      winSetup && `<a href="${winSetup.browser_download_url}">Windows (.exe)</a>`,
      macDmg && `<a href="${macDmg.browser_download_url}">macOS (.dmg)</a>`,
      linuxAppImage && `<a href="${linuxAppImage.browser_download_url}">Linux (.AppImage)</a>`,
      linuxDeb && `<a href="${linuxDeb.browser_download_url}">Linux (.deb)</a>`,
    ].filter(Boolean);

    others.innerHTML = `<strong>All platforms:</strong> ${links.join(' · ')}`;
  } catch {
    info.textContent = 'View all installers on GitHub Releases.';
  }
})();
</script>
```
