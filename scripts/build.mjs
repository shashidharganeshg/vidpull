import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const root = process.cwd();
const dist = path.join(root, 'dist');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else copyFile(s, d);
  }
}

async function build() {
  fs.rmSync(dist, { recursive: true, force: true });
  ensureDir(dist);

  // Copy manifest & static assets
  copyFile(path.join(root, 'manifest.json'), path.join(dist, 'manifest.json'));
  copyDir(path.join(root, 'icons'), path.join(dist, 'icons'));

  // Copy HTML & CSS files
  copyFile(path.join(root, 'src/popup/popup.html'), path.join(dist, 'popup/popup.html'));
  copyFile(path.join(root, 'src/popup/popup.css'), path.join(dist, 'popup/popup.css'));
  copyFile(path.join(root, 'src/dashboard/dashboard.html'), path.join(dist, 'dashboard/dashboard.html'));
  copyFile(path.join(root, 'src/dashboard/dashboard.css'), path.join(dist, 'dashboard/dashboard.css'));
  copyFile(path.join(root, 'src/offscreen/offscreen.html'), path.join(dist, 'offscreen/offscreen.html'));

  // Bundle JS entry points with esbuild (100% self-contained, MV3 CSP compliant)
  const common = {
    bundle: true,
    sourcemap: false,
    minify: false,
    target: ['chrome114'],
    logLevel: 'info',
  };

  await Promise.all([
    esbuild.build({
      ...common,
      entryPoints: [path.join(root, 'src/background/service-worker.js')],
      outfile: path.join(dist, 'background/service-worker.js'),
      format: 'esm',
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.join(root, 'src/content/detector.js')],
      outfile: path.join(dist, 'content/detector.js'),
      format: 'iife',
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.join(root, 'src/offscreen/offscreen.js')],
      outfile: path.join(dist, 'offscreen/offscreen.js'),
      format: 'esm',
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.join(root, 'src/popup/popup.js')],
      outfile: path.join(dist, 'popup/popup.js'),
      format: 'esm',
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.join(root, 'src/dashboard/dashboard.js')],
      outfile: path.join(dist, 'dashboard/dashboard.js'),
      format: 'esm',
    }),
  ]);

  console.log('Build complete ->', dist);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
