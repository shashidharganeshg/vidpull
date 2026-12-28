<div align="center">
  <img src="icons/icon-128.png" alt="VidPull Logo" width="92" height="92">
  <h1>VidPull</h1>
  <h3>Grab videos from almost any webpage — fast, free, and 100% private.</h3>
  <p>No ads. No sign-ups. No paywalls. No sneaky uploads to random servers.<br>Just click, pick your quality, and save straight to your computer.</p>

  <br>

  <p>
    <a href="https://github.com/shashidharganeshg/vidpull/raw/main/release/vidpull-extension-v1.0.0.zip">
      <img src="https://img.shields.io/badge/⬇_DOWNLOAD_VIDPULL-v1.0.0_(.zip)-4F46E5?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Download VidPull v1.0.0">
    </a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Works_on-Chrome_%7C_Edge_%7C_Brave-0EA5E9?style=flat-square" alt="Works on Chrome, Edge, Brave">
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/100%25-Free_%26_Open_Source-6366F1?style=flat-square" alt="Free and Open Source">
  </p>

  <p>
    <a href="#-install-in-30-seconds">Install</a> •
    <a href="#-how-to-use">How to Use</a> •
    <a href="#-why-youll-love-it">Features</a> •
    <a href="#-for-developers--technical-details">For Developers</a> •
    <a href="LICENSE">MIT License</a>
  </p>
</div>

---

> [!NOTE]
> **Heads-up:** This is a **vibe-coded project** built with AI for personal use and shared freely for everyone else. It's provided **"as is"** under the [MIT License](LICENSE) — things may occasionally be quirky on unusual websites, and bugs or PRs are always welcome!
>
> Please only download videos you have permission to save, and respect creators, copyright laws, and site rules.

---

## ✨ Why You'll Love It

- 🎯 **Auto-detects videos & audio** — Just play a video and the little badge lights up with what's ready to save.
- 🎬 **Pick your quality** — Choose 1080p, 720p, 480p, or grab audio-only when available.
- ⚡ **Fast & smooth downloads** — Grabs video pieces in parallel and keeps original quality.
- 🔴 **Record live & tricky videos** — Save live streams as they play, or hit **Record Video** on stubborn web players.
- 👀 **Preview & cast first** — Watch right inside the extension before saving, pop it into Picture-in-Picture, or cast it to your TV.
- 📁 **Save where you want** — Pick a custom subfolder inside `Downloads`, or tell it to ask you every time.
- 🌙 **Light & Dark mode** — Clean, uncluttered popup plus a full local **Dashboard** with your download history.
- 🔒 **Actually private** — Everything happens right inside your browser. Zero tracking, zero accounts, zero cloud servers.

---

## 🚀 Install in 30 Seconds

1. **Download:** Click the big purple **[Download VidPull v1.0.0 (.zip)](https://github.com/shashidharganeshg/vidpull/raw/main/release/vidpull-extension-v1.0.0.zip)** button above.
2. **Unzip:** Right-click the downloaded `.zip` file and extract it into a folder you'll keep (like `Documents/VidPull`).
3. **Open Extensions:** Paste this into your browser's address bar:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
4. **Turn on Developer mode:** Flip the switch in the top-right corner.
5. **Load the extension:** Click **Load unpacked** and select the unzipped folder (the one with `manifest.json` inside).
6. **Pin it:** Click the puzzle icon 🧩 in your toolbar and pin **VidPull** so it's always one click away!

> **Updating later?** Download the newest zip, replace the old folder's files, and click the little reload arrow ↻ on VidPull inside `chrome://extensions`.

---

## 🖱️ How to Use

1. Open any webpage with a video or audio clip and hit play.
2. Click the **VidPull** icon in your toolbar — you'll see a list of everything found on the page.
3. Click **Download** (or pick a quality from the dropdown first).
   - Want to double-check before saving? Hit **Preview**.
   - Watching a live stream or a video without a download button? Hit **Record**.
   - Want to grab several items at once? Check the boxes and click **Download**.
   - Want to organize your files? Click the **Dashboard** icon (4 squares) → **Settings** to pick a subfolder or turn on **Always Ask Where to Save**.

---

## Good to Know

- **What about YouTube, Netflix, Disney+, etc.?** Sites that lock their videos with copyright protection (DRM) or strict restrictions won't let VidPull download them — VidPull shows a clear badge instead of trying to break those locks.
- **Page recordings** made with the **Record Video** button go straight to your browser's main `Downloads` folder.

---

## 🤝 Want to Help?

Spotted a bug, a weird website, or an idea to make VidPull better? Open an issue or send a pull request — everyone's welcome!

---

## 🛠️ For Developers & Technical Details

<details>
<summary><strong>Click to expand project setup, architecture & technical specs</strong></summary>

### Stack & Capabilities
- **Manifest V3** Chrome/Chromium extension — zero external backend, 100% local processing.
- **Network & DOM detection:** `chrome.webRequest` sniffer + `MutationObserver` scanner for `<video>`, `<audio>`, `<source>`, OpenGraph, JSON-LD, and direct media links. Supports `MP4`, `WebM`, `MOV`, `MKV`, `HLS (.m3u8)`, `DASH (.mpd)`, `MP3`, `M4A`, `WAV`, `FLAC`, `OGG`, and `OPUS`.
- **Header preservation:** Temporary `declarativeNetRequest` session rules pass `Referer`/`Origin` headers for hotlink-protected streams.
- **Manifest parsing:** Zero-dependency HLS master/media playlist & DASH MPD XML parser (`src/shared/manifest-parser.js`) with resolution ladder, codec/bitrate metadata, live detection, and accurate DRM detection (Widevine, PlayReady, FairPlay, ClearKey, CENC).
- **Offscreen download engine (`src/offscreen/offscreen.js`):**
  - Multi-threaded parallel segment downloader with retry & exponential backoff, plus parallel byte-range downloads for large direct files (≥ 5 MB).
  - Non-DRM **AES-128** HLS decryption via the Web Crypto API.
  - Local MPEG-TS → MP4 transmuxing via [`mux.js`](https://github.com/videojs/mux.js) (per-segment flushing for interleaved A/V fragments, monotonic `mfhd.sequence_number`, and in-place `mvhd`/`tkhd`/`mdhd` real-duration patching, with `.ts` fallback).
  - Live HLS rolling-playlist recorder and pause/resume/cancel/retry task queue.
- **Preview & Casting:** Built-in player using [`hls.js`](https://github.com/videojs/hls.js) + native HTML5 media, Picture-in-Picture, and Remote Playback API (`video.remote.prompt()`).
- **In-Page Capture:** `video.captureStream()` + `MediaRecorder` in `src/content/detector.js`.
- **Local Dashboard (`src/dashboard/`):** Downloads queue, persistent searchable history (`chrome.storage.local`), Stream Inspector (paste any `.m3u8`, `.mpd`, or direct URL), and Settings (theme, thread count 1–12, HLS output format, filename template, subfolder, `saveAs` toggle, min file size, auto-detect, notifications).
- **Known limitation:** Split non-DRM DASH streams with separate video/audio `AdaptationSet`s currently download as separate tracks (`.mp4` or `.m4a`).

### Build & Run Tests Locally

Requires [Node.js](https://nodejs.org/) 18+.

```bash
git clone https://github.com/shashidharganeshg/vidpull.git
cd vidpull
npm install
npm run icons      # Generate PNG icons (16, 32, 48, 128)
npm run build      # Bundle Manifest V3 extension into dist/
npm run test:e2e   # Run automated Chrome E2E verification suite
```

After building, load the `dist/` folder via **Load unpacked** in `chrome://extensions`.

### Project Structure

```text
vidpull/
├── manifest.json                   # Manifest V3 config
├── release/
│   └── vidpull-extension-v1.0.0.zip # Prebuilt ready-to-load extension zip
├── scripts/
│   ├── generate-icons.mjs          # Pure Node PNG icon generator
│   └── build.mjs                   # esbuild bundler -> dist/
├── src/
│   ├── background/service-worker.js # webRequest sniffer, DNR headers, queue & downloads
│   ├── content/detector.js          # DOM scanner, MutationObserver, MediaRecorder, Cast
│   ├── offscreen/offscreen.js       # Parallel downloader, AES-128, mux.js transmuxer, live recorder
│   ├── shared/                      # constants, utils, manifest-parser, storage
│   ├── popup/                       # Toolbar popup UI
│   └── dashboard/                   # Local dashboard (Downloads, History, Inspector, Settings)
├── tests/
│   ├── test-server.mjs             # Local HTTP test bench
│   └── verify-extension.mjs        # Real Chrome E2E verification script
└── dist/                           # Built extension
```

### Open-Source Libraries
- [`mux.js`](https://github.com/videojs/mux.js) — Apache-2.0
- [`hls.js`](https://github.com/videojs/hls.js) — Apache-2.0
- [`esbuild`](https://esbuild.github.io/) — MIT

</details>

---

## License

Released under the [MIT License](LICENSE) — free to use, tweak, and share.
