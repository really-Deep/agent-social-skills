/**
 * @fileoverview Exports a previz page to one silent MP4 on disk.
 *
 * Why this exists: the page renders every frame itself (WebCodecs plus mp4-muxer) but a page
 * cannot save a file to your folder. This script opens the page in the Chrome already installed
 * on your machine, asks the page to render its take, and writes the bytes, so the file you
 * upload is exactly what the page shows.
 *
 * What it is: a clean export only. No slate, no captions, no name tags, no floor arrows, and no
 * sound track (the page's video encoder never writes one). One take, one file.
 *
 * Usage:
 *   node export-takes.mjs <page-url> <out-dir> [--name previz] [--size 1280x720] [--fps 24]
 *
 *   <page-url>  The served page, e.g. http://localhost:8123/index.html (serve the folder with
 *               `python3 -m http.server 8123`; a page opened from a file:// path cannot load).
 *   <out-dir>   Where to write the file; created if missing.
 *   --name      File name without ".mp4" (default "previz").
 *   --size      Width x height in pixels. Use the clip's shape: 1280x720 for 16:9,
 *               720x1280 for 9:16 (default 1280x720).
 *   --fps       Frames per second (default 24).
 *
 * Needs: Node 18 or newer, `npm install` once in this folder, and Google Chrome installed.
 * Set CHROME_PATH to a Chrome or Chromium executable if yours is somewhere unusual.
 * Side effects: writes <out-dir>/<name>.mp4; nothing is sent anywhere.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [url, outDir, ...rest] = process.argv.slice(2);
if (!url || !outDir) {
  console.error('usage: node export-takes.mjs <page-url> <out-dir> [--name previz] [--size 1280x720] [--fps 24]');
  process.exit(2);
}
const option = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : fallback; };
const name = option('name', 'previz');
const [width, height] = option('size', '1280x720').split('x').map(Number);
const fps = Number(option('fps', '24'));
if (!(width > 0 && height > 0 && fps > 0)) { console.error('--size must look like 1280x720 and --fps must be a number'); process.exit(2); }

fs.mkdirSync(outDir, { recursive: true });
// A real, off-screen window keeps the graphics card, so a take takes seconds. Headless Chrome falls
// back to software drawing and takes minutes.
const launch = { headless: false, args: ['--window-position=-2600,0', '--ignore-gpu-blocklist'] };
if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH; else launch.channel = 'chrome';
const browser = await chromium.launch(launch).catch((error) => {
  console.error(`Could not start Chrome (${error.message.split('\n')[0]}). Install Google Chrome, or set CHROME_PATH to a Chrome or Chromium executable.`);
  process.exit(1);
});
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', (error) => { errors.push(error.message); console.error('page error:', error.message); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.previz?.ready, null, { timeout: 30000 }).catch(() => {
  console.error('The page never became ready. Open it in your own browser and read its console.');
  process.exit(1);
});
const takes = await page.evaluate(() => window.previz.takes());
if (takes.length !== 1) { console.error(`A previz for one clip has exactly one take; this page has ${takes.length}.`); await browser.close(); process.exit(1); }

const started = Date.now();
const encoded = await page.evaluate(async ({ no, width, height, fps }) => {
  const blob = await window.previz.exportTake(no, { width, height, fps, overlay: false });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}, { no: takes[0].no, width, height, fps });
const file = path.join(outDir, `${name}.mp4`);
fs.writeFileSync(file, Buffer.from(encoded, 'base64'));
console.log(`${file}  ${(fs.statSync(file).size / 1e6).toFixed(1)} MB  ${((Date.now() - started) / 1000).toFixed(1)} s  (${takes[0].t1 - takes[0].t0} s of film)`);
await browser.close();
if (errors.length) process.exit(1);
