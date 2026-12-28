<div align="center">
  <img src="icons/icon-128.png" alt="VidPull Logo" width="88" height="88">
  <h1>VidPull</h1>
  <p><strong>A 100% local, open-source Manifest V3 video &amp; stream downloader extension for Chrome, Edge, and Brave.</strong></p>

  <p>
    <a href="https://github.com/shashidharganeshg/vidpull/releases/latest/download/vidpull-extension-v1.0.0.zip">
      <img src="https://img.shields.io/badge/Download-VidPull%20v1.0.0%20(.zip)-4F46E5?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Download VidPull v1.0.0">
    </a>
    <a href="https://github.com/shashidharganeshg/vidpull/releases/latest">
      <img src="https://img.shields.io/github/v/release/shashidharganeshg/vidpull?style=for-the-badge&color=0EA5E9" alt="Latest Release">
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License">
    </a>
    <img src="https://img.shields.io/badge/Manifest-V3-6366F1?style=for-the-badge" alt="Manifest V3">
  </p>

  <p>
    <a href="#quick-install">Install</a> •
    <a href="#features">Features</a> •
    <a href="#download-location-settings">Download Location</a> •
    <a href="#build-from-source">Build</a> •
    <a href="#disclaimer">Disclaimer</a> •
    <a href="LICENSE">License</a>
  </p>
</div>

---

> [!IMPORTANT]
> **Disclaimer — Vibe-Coded Open-Source Project:**
> This extension is a **vibe-coded project** created with AI assistance for personal use and shared openly for others who might find it useful. It is provided **"as is"** under the [MIT License](LICENSE) without warranties or guarantees — review the code, test on your setup, and expect occasional quirks on unusual video sites.
>
> Use VidPull responsibly and only download media you have permission or legal rights to save. Respect copyright laws and website terms of service. VidPull does **not** bypass DRM encryption.

---

## Features

| Capability | Details |
| --- | --- |
| **Automatic Media Detection** | Sniffs network traffic (`chrome.webRequest`) and scans DOM elements (`<video>`, `<audio>`, `<source>`, OpenGraph, JSON-LD, direct media links) via `MutationObserver`. Supports **MP4, WebM, MOV, MKV, HLS (`.m3u8`), DASH (`.mpd`), MP3, M4A, WAV, FLAC, OGG, and OPUS**. |
| **Quality & Track Selection** | Parses HLS master/media playlists and DASH MPD manifests to list resolutions, codecs, bitrates, and separate audio tracks. |
| **Parallel Downloads & Resume** | Multi-threaded segment downloader with retry & exponential backoff, plus parallel byte-range downloads for large direct files (≥ 5 MB). Queue supports pause, resume, cancel, retry, and batch multi-select. |
| **Local HLS → MP4 Transmuxing** | Transmuxes MPEG-TS segments into properly interleaved fragmented `.mp4` locally using [`mux.js`](https://github.com/videojs/mux.js) (zero re-encoding, original quality preserved, accurate duration headers, monotonic `mfhd` sequence numbers, `.ts` fallback). |
| **AES-128 Decryption** | Supports standard non-DRM AES-128 HLS streams using the browser's built-in Web Crypto API. |
| **Live Recording & Page Capture** | Record rolling live HLS playlists (no `#EXT-X-ENDLIST`) directly to disk, or capture playing HTML5 `<video>` elements (including blob/MSE streams) with `MediaRecorder`. |
| **In-Browser Preview, PiP & Cast** | Preview detected streams inside the popup or Dashboard using [`hls.js`](https://github.com/videojs/hls.js) and native HTML5 playback, with Picture-in-Picture and Remote Playback casting (`video.remote.prompt()`). |
| **Download Location Controls** | Set a custom subfolder inside your browser's `Downloads` folder (with live path preview), toggle **Always Ask Where to Save** for any folder/drive, or jump straight to browser download settings. |
| **Local Companion Dashboard** | Full-page tab with **Downloads** (queue & live captures), **History** (searchable local log in `chrome.storage.local`), **Stream Inspector** (paste any `.m3u8`, `.mpd`, or direct URL), and **Settings** (`Auto` / `Light` / `Dark` theme, concurrency, format, filename template). |
| **Privacy-First & Zero Backend** | 100% local processing inside your browser — no tracking, no analytics, no accounts, no cloud uploads. |

---

## Quick Install

1. Click the **Download VidPull v1.0.0 (.zip)** button above (or visit the [Releases page](https://github.com/shashidharganeshg/vidpull/releases/latest)).
2. **Unzip** `vidpull-extension-v1.0.0.zip` into a permanent folder on your computer.
3. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
4. Enable **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select the unzipped folder containing `manifest.json`.
6. Pin **VidPull** to your toolbar and open any page with video/audio media.

---

## Download Location Settings

Open **VidPull → Dashboard icon → Settings**:

- **Download Subfolder:** Save files inside a relative subfolder of your browser's `Downloads` folder (e.g., `VidPull` or `Videos/Courses`). Input is sanitized automatically.
- **Always Ask Where to Save:** Enable to trigger your browser's native **Save As** dialog on every download so you can choose any drive or directory.
- **Change Default Folder:** One-click shortcut to `chrome://settings/downloads` to permanently change your browser's default download location.

> Because browser security policies prevent extensions from silently writing to arbitrary absolute OS paths, relative subfolders and the Save As dialog are the standard supported methods.

---

## Limitations & DRM Notice

- **DRM-Protected Streams:** Streams protected by Widevine, PlayReady, FairPlay, ClearKey, or CENC encryption are flagged with a `DRM` badge and cannot be downloaded or bypassed.
- **Restricted Platforms:** Some platforms (such as YouTube and major subscription DRM services) are intentionally excluded.
- **Split DASH Audio/Video:** Non-DRM DASH streams with separate video and audio tracks are currently downloaded as individual tracks (video `.mp4` or audio `.m4a`).
- **In-Page `Record Video`:** Uses `<a download>` via `MediaRecorder`, so recordings save to your browser's root `Downloads` folder.

---

## Build from Source

Requires [Node.js](https://nodejs.org/) 18+.

```bash
git clone https://github.com/shashidharganeshg/vidpull.git
cd vidpull
npm install
npm run icons      # Generate PNG icons (16, 32, 48, 128)
npm run build      # Bundle Manifest V3 extension into dist/
npm run test:e2e   # Run automated Chrome end-to-end verification suite
```

After building, load the generated `dist/` folder via **Load unpacked** in `chrome://extensions`.

---

## Project Structure

```text
vidpull/
├── manifest.json                 # Chrome/Chromium Manifest V3 config
├── scripts/
│   ├── generate-icons.mjs        # Pure Node PNG icon generator
│   └── build.mjs                 # esbuild bundler -> dist/
├── src/
│   ├── background/service-worker.js  # webRequest sniffer, DNR headers, queue & downloads
│   ├── content/detector.js           # DOM scanner, MutationObserver, MediaRecorder, Cast
│   ├── offscreen/offscreen.js        # Parallel downloader, AES-128, mux.js transmuxer, live recorder
│   ├── shared/                       # constants, utils, manifest-parser, storage
│   ├── popup/                        # Toolbar popup UI (Light/Dark, filters, preview modal)
│   └── dashboard/                    # Local dashboard (Downloads, History, Inspector, Settings)
├── tests/
│   ├── test-server.mjs           # Local HTTP test bench (VOD, HLS, AES-128, DASH, Live, DRM)
│   └── verify-extension.mjs      # Real Chrome E2E verification script
└── dist/                         # Built extension ready to load unpacked
```

---

## Open-Source Libraries & Credits

- [`mux.js`](https://github.com/videojs/mux.js) — Apache-2.0
- [`hls.js`](https://github.com/videojs/hls.js) — Apache-2.0
- [`esbuild`](https://esbuild.github.io/) — MIT

---

## Contributing

Contributions, bug reports, and PRs are welcome! Since this is a vibe-coded open-source project, feel free to open an issue or submit a pull request to improve compatibility, fix edge cases, or add features.

## License

Released under the [MIT License](LICENSE).
