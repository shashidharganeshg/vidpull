import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = process.cwd();
const EXT_PATH = path.join(ROOT, 'dist');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures');
const SHOT_DIR = path.join(ROOT, 'tests', 'screenshots');
const DL_DIR = path.join(ROOT, 'tests', 'downloads');
const PORT = 8765;
const BASE_URL = `http://127.0.0.1:${PORT}`;

fs.mkdirSync(FIXTURE_DIR, { recursive: true });
fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.mkdirSync(DL_DIR, { recursive: true });

// Clean previous downloads
for (const f of fs.readdirSync(DL_DIR)) {
  fs.rmSync(path.join(DL_DIR, f), { recursive: true, force: true });
}

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const CHROME_PATH = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_PATH) throw new Error('No Chromium browser found');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function logResult(name, ok, detail = '') {
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) results.failed++;
  else results.passed++;
}

const results = { passed: 0, failed: 0 };

async function generateRealVideoFixture(browser) {
  const outWebm = path.join(FIXTURE_DIR, 'sample-video.webm');
  if (fs.existsSync(outWebm) && fs.statSync(outWebm).size > 10_000) {
    console.log('Using existing fixture:', outWebm);
    return;
  }
  const page = await browser.newPage();
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 600_000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((res) => (rec.onstop = res));
    rec.start();

    for (let f = 0; f < 48; f++) {
      const grad = ctx.createLinearGradient(0, 0, 640, 360);
      grad.addColorStop(0, `hsl(${(f * 6) % 360}, 72%, 45%)`);
      grad.addColorStop(1, `hsl(${(f * 6 + 120) % 360}, 78%, 35%)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('VidPull Test Video', 320, 165);
      ctx.font = '20px monospace';
      ctx.fillText(`Frame ${f + 1}/48`, 320, 205);
      ctx.beginPath();
      ctx.arc(100 + f * 9, 265, 16, 0, Math.PI * 2);
      ctx.fill();
      await new Promise((r) => setTimeout(r, 42));
    }
    rec.stop();
    await done;
    const blob = new Blob(chunks, { type: mime });
    const ab = await blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  });
  await page.close();
  fs.writeFileSync(outWebm, Buffer.from(base64, 'base64'));
  console.log(`Generated real playable video fixture: ${outWebm} (${fs.statSync(outWebm).size} bytes)`);
}

async function run() {
  // Start local test HTTP server
  const serverProc = spawn(process.execPath, [path.join(ROOT, 'tests', 'test-server.mjs')], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TEST_PORT: String(PORT) }
  });
  serverProc.stderr.on('data', (d) => console.error('SERVER ERR:', d.toString()));
  serverProc.stdout.on('data', (d) => console.log('SERVER:', d.toString().trim()));
  await new Promise((resolve) => {
    serverProc.stdout.once('data', resolve);
    setTimeout(resolve, 1500);
  });

  let browser;
  const consoleErrors = [];
  try {
    console.log('Launching browser:', CHROME_PATH);
    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: 'new',
      pipe: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        '--enable-unsafe-extension-debugging',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required',
        '--window-size=1280,900'
      ]
    });

    // Load unpacked extension via CDP Extensions domain (Chrome 137+)
    const browserCdp = await browser.target().createCDPSession();
    const loadRes = await browserCdp.send('Extensions.loadUnpacked', { path: EXT_PATH });
    const extIdFromCdp = loadRes?.id || '';
    console.log('Loaded unpacked extension via CDP:', extIdFromCdp);

    // Generate real playable video fixture using Chrome Canvas + MediaRecorder
    await generateRealVideoFixture(browser);

    // Log any service worker console/errors
    const extId = extIdFromCdp;
    browser.on('targetcreated', async (t) => {
      if (t.type() === 'service_worker') {
        console.log('Target created (service_worker):', t.url());
      }
    });
    logResult('Extension loaded via CDP', Boolean(extId), `ID: ${extId}`);

    // Open a tiny probe page to inspect extension runtime status & wake SW
    const probeTargets = browser.targets().map((t) => `${t.type()}:${t.url()}`);
    console.log('Initial targets:', probeTargets);

    // Open test page with real video, audio, HLS, DASH, live & DRM streams
    const testPage = await browser.newPage();
    testPage.on('pageerror', (e) => consoleErrors.push(`page: ${e.message}`));
    testPage.on('requestfailed', (req) => console.log('REQ FAILED:', req.url(), req.failure()?.errorText));
    await testPage.setViewport({ width: 1100, height: 800 });
    await testPage.goto(`${BASE_URL}/index.html`, { waitUntil: 'load', timeout: 15000 });
    await sleep(2000);
    console.log('Current targets after testPage load:', browser.targets().map((t) => `${t.type()}:${t.url()}`));

    // Capture test page screenshot
    await testPage.screenshot({ path: path.join(SHOT_DIR, '01-test-page.png') });

    // Open a controller page on chrome-extension:// so we can call chrome.* APIs cleanly
    const dashboardPage = await browser.newPage();
    dashboardPage.on('pageerror', (e) => consoleErrors.push(`dashboard: ${e.message}`));
    dashboardPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`dashboard-console: ${m.text()}`);
    });
    await dashboardPage.setViewport({ width: 1200, height: 860 });

    // Direct Chrome downloads to our test folder via CDP
    const cdp = await dashboardPage.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: DL_DIR,
      eventsEnabled: true
    });

    await dashboardPage.goto(`chrome-extension://${extId}/dashboard/dashboard.html`, { waitUntil: 'domcontentloaded' });
    await sleep(500);

    // Find the testPage Chrome tabId
    const testTabId = await dashboardPage.evaluate(async (baseUrl) => {
      const tabs = await chrome.tabs.query({});
      const match = tabs.find((t) => t.url && t.url.startsWith(baseUrl));
      return match ? match.id : -1;
    }, BASE_URL);
    logResult('Found test page tab ID', testTabId >= 0, `tabId=${testTabId}`);

    // Verify detected media items on test page
    const mediaRes = await dashboardPage.evaluate(
      async (tabId) => await chrome.runtime.sendMessage({ type: 'GET_TAB_MEDIA', tabId }),
      testTabId
    );
    const items = mediaRes?.items || [];
    const formats = items.map((i) => `${i.kind}:${i.url.split('/').pop()}`);
    logResult('Media detected on page', items.length >= 5, `${items.length} items -> ${formats.join(', ')}`);

    const hasVideo = items.some((i) => i.kind === 'video' && i.url.includes('sample-video'));
    const hasAudio = items.some((i) => i.kind === 'audio' && i.url.includes('sample-audio'));
    const hasHlsMaster = items.some((i) => i.kind === 'hls' && i.url.includes('master.m3u8'));
    const hasHlsLive = items.some((i) => i.kind === 'hls' && i.url.includes('live.m3u8'));
    const hasDash = items.some((i) => i.kind === 'dash' && i.url.includes('stream.mpd'));
    const hasDrm = items.some((i) => i.kind === 'hls' && i.url.includes('drm.m3u8'));

    logResult('Detected direct HTML5 video', hasVideo);
    logResult('Detected HTML5 audio', hasAudio);
    logResult('Detected HLS master VOD', hasHlsMaster);
    logResult('Detected HLS live stream', hasHlsLive);
    logResult('Detected DASH MPD stream', hasDash);
    logResult('Detected DRM HLS manifest', hasDrm);

    // Test manifest inspection for all 4 stream types
    const inspectMaster = await dashboardPage.evaluate(
      async (u) => await chrome.runtime.sendMessage({ type: 'INSPECT_MANIFEST', url: u }),
      `${BASE_URL}/hls/master.m3u8`
    );
    logResult(
      'HLS master parser (variants + audio)',
      inspectMaster?.ok && inspectMaster.data.variants.length === 3 && inspectMaster.data.audioTracks.length === 1,
      `variants=${inspectMaster?.data?.variants?.map((v) => v.qualityLabel).join('/')}, audio=${inspectMaster?.data?.audioTracks?.length}`
    );

    const inspectLive = await dashboardPage.evaluate(
      async (u) => await chrome.runtime.sendMessage({ type: 'INSPECT_MANIFEST', url: u }),
      `${BASE_URL}/hls/live.m3u8`
    );
    logResult('HLS live detection (no ENDLIST)', inspectLive?.ok && inspectLive.data.isLive === true);

    const inspectDrm = await dashboardPage.evaluate(
      async (u) => await chrome.runtime.sendMessage({ type: 'INSPECT_MANIFEST', url: u }),
      `${BASE_URL}/hls/drm.m3u8`
    );
    logResult('HLS DRM detection (SAMPLE-AES)', inspectDrm?.ok && inspectDrm.data.hasDrm === true);

    const inspectDash = await dashboardPage.evaluate(
      async (u) => await chrome.runtime.sendMessage({ type: 'INSPECT_MANIFEST', url: u }),
      `${BASE_URL}/dash/stream.mpd`
    );
    logResult(
      'DASH MPD parser (video + audio tracks)',
      inspectDash?.ok && inspectDash.data.variants.length === 2 && inspectDash.data.audioTracks.length === 1,
      `video=${inspectDash?.data?.variants?.map((v) => v.qualityLabel).join('/')}, audio=${inspectDash?.data?.audioTracks?.length}`
    );

    // Open actual Popup UI targeting our test tab and screenshot Light + Dark modes!
    const popupPage = await browser.newPage();
    popupPage.on('pageerror', (e) => consoleErrors.push(`popup: ${e.message}`));
    popupPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`popup-console: ${m.text()}`);
    });
    await popupPage.setViewport({ width: 430, height: 600 });
    await popupPage.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${testTabId}`, {
      waitUntil: 'domcontentloaded'
    });
    await sleep(900);

    // Click "Load Qualities" on each HLS/DASH card (re-querying since each click re-renders the list)
    for (let i = 0; i < 6; i++) {
      const btn = await popupPage.$('.btn-inspect:not([disabled])');
      if (!btn) break;
      await btn.click();
      await sleep(450);
    }
    await sleep(500);

    // Screenshot Popup in Light mode (hide transient toast for clean capture)
    await popupPage.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      const t = document.getElementById('toast');
      if (t) t.classList.add('hidden');
    });
    await sleep(150);
    await popupPage.screenshot({ path: path.join(SHOT_DIR, '02-popup-light.png') });

    // Check popup UI controls: count pills, search, checkboxes, batch button
    const cardCountAll = await popupPage.$$eval('.media-card', (els) => els.length);
    logResult('Popup renders detected media cards', cardCountAll >= 5, `cards=${cardCountAll}`);

    const variantDropdowns = await popupPage.$$eval('.variant-select', (els) => els.length);
    logResult('Popup displays quality variant dropdowns', variantDropdowns >= 1, `dropdowns=${variantDropdowns}`);

    // Filter test: Streams
    await popupPage.click('.pill[data-filter="stream"]');
    await sleep(200);
    const streamCount = await popupPage.$$eval('.media-card', (els) => els.length);
    logResult('Popup Streams filter works', streamCount >= 3 && streamCount < cardCountAll, `streams=${streamCount}`);

    // Switch back to All & Dark mode
    await popupPage.click('.pill[data-filter="all"]');
    await popupPage.click('#btnTheme');
    await sleep(250);
    await popupPage.screenshot({ path: path.join(SHOT_DIR, '03-popup-dark.png') });

    // Multi-select batch button test
    const firstChecks = await popupPage.$$('.card-check:not([disabled])');
    if (firstChecks.length >= 2) {
      await firstChecks[0].click();
      await firstChecks[1].click();
      await sleep(150);
    }
    const selCountText = await popupPage.$eval('#selectedCount', (el) => el.textContent);
    logResult('Popup batch selection counter updates', selCountText === '2', `selected=${selCountText}`);

    // Preview modal test on the direct HTML5 video card
    const previewBtn = await popupPage.$('.media-card[data-id] [data-action="preview"]');
    if (previewBtn) {
      // Find specifically the sample-video card's preview button
      const clickedVideo = await popupPage.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('.media-card'));
        const vid = cards.find((c) => c.textContent.includes('WEBM') || c.textContent.includes('MP4') || c.textContent.includes('Animated'));
        if (vid) {
          vid.querySelector('[data-action="preview"]').click();
          return true;
        }
        return false;
      });
      await sleep(800);
      const modalVisible = await popupPage.$eval('#previewModal', (el) => !el.classList.contains('hidden'));
      logResult('Popup preview modal opens', clickedVideo && modalVisible);
      await popupPage.screenshot({ path: path.join(SHOT_DIR, '04-popup-preview.png') });
      await popupPage.click('#btnClosePreview');
      await sleep(200);
    }

    // Trigger REAL downloads through the extension engine:
    // Switch toast clear wait so popup screenshots don't show leftover toast
    await popupPage.evaluate(() => { const t = document.getElementById('toast'); if (t) t.classList.add('hidden'); });
    // 1. Direct video download
    await dashboardPage.evaluate(async (baseUrl) => {
      await chrome.runtime.sendMessage({
        type: 'START_DOWNLOAD',
        options: { url: `${baseUrl}/media/sample-video.webm`, kind: 'video', format: 'WEBM', title: 'DirectVideoTest' }
      });
    }, BASE_URL);

    // 2. HLS VOD download (parallel segments + transmux/fallback)
    await dashboardPage.evaluate(async (baseUrl) => {
      await chrome.runtime.sendMessage({
        type: 'START_DOWNLOAD',
        options: { url: `${baseUrl}/hls/720p.m3u8`, kind: 'hls', format: 'HLS', title: 'HlsVodTest', qualityLabel: '720p' }
      });
    }, BASE_URL);

    // 3. HLS AES-128 encrypted download (Web Crypto decryption test)
    await dashboardPage.evaluate(async (baseUrl) => {
      await chrome.runtime.sendMessage({
        type: 'START_DOWNLOAD',
        options: { url: `${baseUrl}/hls/encrypted.m3u8`, kind: 'hls', format: 'HLS', title: 'AesEncryptedTest', qualityLabel: 'AES128' }
      });
    }, BASE_URL);

    // 4. DASH MPD segment download & fMP4 assembly
    await dashboardPage.evaluate(async (baseUrl) => {
      await chrome.runtime.sendMessage({
        type: 'START_DOWNLOAD',
        options: { url: `${baseUrl}/dash/stream.mpd`, kind: 'dash', format: 'DASH', title: 'DashVodTest', qualityLabel: '1080p', representationId: 'v1080' }
      });
    }, BASE_URL);

    // 5. Live HLS recording (start -> wait 2.5s -> stop & save)
    const liveTaskRes = await dashboardPage.evaluate(async (baseUrl) => {
      return await chrome.runtime.sendMessage({
        type: 'START_LIVE_RECORD',
        options: { url: `${baseUrl}/hls/live.m3u8`, title: 'LiveStreamTest' }
      });
    }, BASE_URL);
    await sleep(2500);
    await dashboardPage.evaluate(async (taskId) => {
      await chrome.runtime.sendMessage({ type: 'STOP_LIVE_RECORD', taskId });
    }, liveTaskRes.task.id);

    // Wait for all tasks to complete
    await sleep(3000);

    const tasksRes = await dashboardPage.evaluate(async () => await chrome.runtime.sendMessage({ type: 'GET_TASKS' }));
    const tasks = tasksRes?.tasks || [];
    for (const title of ['DirectVideoTest', 'HlsVodTest', 'AesEncryptedTest', 'DashVodTest', 'LiveStreamTest']) {
      const t = tasks.find((x) => (x.title || '').includes(title));
      logResult(
        `Download task: ${title}`,
        t && t.status === 'completed',
        t ? `status=${t.status}, size=${t.totalBytes || t.downloadedBytes}B, file=${t.filename}${t.error ? ', err=' + t.error : ''}` : 'missing'
      );
    }

    // Screenshot Dashboard Downloads tab (bring to front so Chromium renders frame)
    await dashboardPage.bringToFront();
    await sleep(300);
    await dashboardPage.screenshot({ path: path.join(SHOT_DIR, '05-dashboard-downloads.png') });

    // Switch to History tab & verify persistence
    await dashboardPage.click('.nav-item[data-tab="history"]');
    await sleep(400);
    const histCount = await dashboardPage.$$eval('#historyContainer .history-row', (els) => els.length);
    logResult('Dashboard History shows completed downloads', histCount >= 4, `historyRows=${histCount}`);
    await dashboardPage.screenshot({ path: path.join(SHOT_DIR, '06-dashboard-history.png') });

    // Switch to Stream Inspector tab & inspect HLS master URL
    await dashboardPage.click('.nav-item[data-tab="inspector"]');
    await dashboardPage.type('#inspectUrlInput', `${BASE_URL}/hls/master.m3u8`);
    await dashboardPage.click('#btnInspectUrl');
    await sleep(1000);
    const variantCardCount = await dashboardPage.$$eval('#inspectorVariants .variant-card', (els) => els.length);
    logResult('Dashboard Stream Inspector renders quality cards', variantCardCount >= 4, `cards=${variantCardCount}`);
    await dashboardPage.screenshot({ path: path.join(SHOT_DIR, '07-dashboard-inspector.png') });

    // Switch to Settings tab & test save (including download location controls)
    await dashboardPage.click('.nav-item[data-tab="settings"]');
    await dashboardPage.select('#setTheme', 'dark');
    await dashboardPage.$eval('#setConcurrency', (el) => { el.value = '8'; });
    await dashboardPage.$eval('#setSubfolder', (el) => { el.value = 'C:\\VidPull\\..\\Movies\\2026'; });
    await dashboardPage.$eval('#setSubfolder', (el) => el.dispatchEvent(new Event('input')));
    await dashboardPage.click('#btnSaveSettings');
    await sleep(400);
    const savedSettings = await dashboardPage.evaluate(async () => await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }));
    logResult(
      'Dashboard Settings persist (incl. sanitized download subfolder)',
      savedSettings?.settings?.theme === 'dark' &&
        savedSettings?.settings?.concurrency === 8 &&
        savedSettings?.settings?.downloadSubfolder === 'VidPull/Movies/2026',
      `theme=${savedSettings?.settings?.theme}, concurrency=${savedSettings?.settings?.concurrency}, subfolder=${savedSettings?.settings?.downloadSubfolder}`
    );
    await dashboardPage.screenshot({ path: path.join(SHOT_DIR, '08-dashboard-settings.png') });

    // Check MediaRecorder page capture
    const recStart = await dashboardPage.evaluate(async (tabId) => {
      return await chrome.runtime.sendMessage({ type: 'START_PAGE_RECORD', tabId });
    }, testTabId);
    await sleep(1500);
    const recStop = await dashboardPage.evaluate(async (tabId) => {
      return await chrome.runtime.sendMessage({ type: 'STOP_PAGE_RECORD', tabId });
    }, testTabId);
    await sleep(800);
    logResult('In-page MediaRecorder video capture', Boolean(recStart?.ok && recStop?.ok), `start=${JSON.stringify(recStart)}`);

    // Check actual downloaded files on disk
    const dlFiles = fs.readdirSync(DL_DIR);
    logResult('Files written to disk by browser', dlFiles.length >= 1, `${dlFiles.length} file(s): ${dlFiles.join(', ')}`);

    console.log('\n=== SUMMARY ===');
    console.log(`Passed: ${results.passed}, Failed: ${results.failed}`);
    if (consoleErrors.length) {
      console.log('Console/Page errors:', consoleErrors);
    } else {
      console.log('Zero console/page errors!');
    }
  } finally {
    if (browser) await browser.close();
    serverProc.kill();
  }
  process.exit(results.failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
