/**
 * Records the README media from the production build.
 *
 *   npm run build && npm run capture
 *
 * Needs a Chromium-based browser and ffmpeg. The browser is looked up in CHROME_PATH, then
 * as an installed Chrome, then as a Playwright-managed Chromium.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve(new URL('..', import.meta.url).pathname);
const media = resolve(root, 'docs/media');
const tmp = resolve(root, '.capture-tmp');
const port = 4317;
const origin = `http://localhost:${port}/`;
const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';

async function launch() {
  const attempts = [
    process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH },
    { channel: 'chrome' },
    {},
  ].filter(Boolean);
  let lastError;
  for (const options of attempts) {
    try {
      return await chromium.launch({ ...options, args: ['--no-sandbox'] });
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`No usable browser found. Set CHROME_PATH.\n${lastError}`);
}

function startPreview() {
  if (!existsSync(resolve(root, 'dist/index.html'))) {
    throw new Error('dist/ is missing. Run "npm run build" first.');
  }
  // Vite is started directly rather than through npx, so killing this process stops the server.
  return spawn(
    process.execPath,
    [
      resolve(root, 'node_modules/vite/bin/vite.js'),
      'preview',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: root, stdio: 'ignore' },
  );
}

async function waitForServer() {
  const built = readFileSync(resolve(root, 'dist/index.html'), 'utf8');
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(origin);
      if (response.ok) {
        // With the port already taken, some other project would answer and end up in the GIFs.
        if ((await response.text()) !== built) {
          throw new Error(`Port ${port} is serving something else. Free it and try again.`);
        }
        return;
      }
    } catch (error) {
      if (String(error.message).startsWith('Port')) throw error;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Preview server did not start');
}

/** Screenshots `locator` every `interval` ms until `done` resolves true, then holds the end. */
async function record(page, locator, name, { interval, done, holdFrames }) {
  const dir = resolve(tmp, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  // The area is fixed once, at the start. ffmpeg needs every frame to be the same size, and
  // an element can grow by a line of text while it is being filmed.
  const box = await locator.boundingBox();
  const clip = {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.ceil(box.width),
    height: Math.ceil(box.height),
  };

  let frame = 0;
  const shoot = async () => {
    const path = resolve(dir, `${String(frame++).padStart(4, '0')}.png`);
    await page.screenshot({ path, clip });
  };

  let finished = false;
  while (!finished) {
    const started = Date.now();
    await shoot();
    finished = await done();
    const wait = interval - (Date.now() - started);
    if (wait > 0) await page.waitForTimeout(wait);
  }
  for (let i = 0; i < holdFrames; i++) await shoot();
  return { dir, frames: frame };
}

function toGif(dir, output, { fps, width, colours = 64 }) {
  const filter =
    `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=${colours}:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;
  const result = spawnSync(
    ffmpeg,
    [
      '-y',
      '-framerate',
      String(fps),
      '-i',
      resolve(dir, '%04d.png'),
      '-vf',
      filter,
      '-loop',
      '0',
      output,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed:\n${result.stderr}`);
}

const finished = (page) => () =>
  page.evaluate(() => document.getElementById('play').textContent === 'Replay');

const server = startPreview();
let browser;
try {
  await waitForServer();
  browser = await launch();
  mkdirSync(media, { recursive: true });

  // Hero: the three default layouts through one full hour, following one shopper. A narrow
  // viewport keeps the settings rail folded away so the lanes fill the frame.
  {
    const context = await browser.newContext({
      viewport: { width: 720, height: 2000 },
      deviceScaleFactor: 1,
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.goto(`${origin}?speed=120&follow=27`);
    await page.evaluate(() => document.fonts.ready);
    const { dir, frames } = await record(page, page.locator('#lanes'), 'hero', {
      interval: 200,
      done: finished(page),
      holdFrames: 30,
    });
    toGif(dir, resolve(media, 'hero.gif'), { fps: 10, width: 640 });
    console.log(`hero.gif: ${frames} frames`);
    await context.close();
  }

  // The long-run panel filling in, from the first shoppers to the summary.
  {
    const context = await browser.newContext({
      viewport: { width: 1000, height: 1000 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    // Scrolling the panel into view is what starts the run. Only the three strips are filmed:
    // the text around them changes height when the summary arrives.
    await page.evaluate(() => document.getElementById('runs').scrollIntoView({ block: 'center' }));
    const { dir, frames } = await record(page, page.locator('#runs'), 'longrun', {
      interval: 60,
      done: () =>
        page.evaluate(() => document.getElementById('long-summary').textContent.length > 0),
      holdFrames: 30,
    });
    toGif(dir, resolve(media, 'longrun.gif'), { fps: 8, width: 900, colours: 96 });
    console.log(`longrun.gif: ${frames} frames`);
    await context.close();
  }

  // Stills: a finished hour in the light theme, and the whole page in the dark one.
  {
    const context = await browser.newContext({
      viewport: { width: 1360, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(`${origin}?follow=27`);
    await page.evaluate(() => document.fonts.ready);
    await page.keyboard.press('s');
    await page.waitForTimeout(300);
    await page.locator('#stage').screenshot({ path: resolve(media, 'run-light.png') });
    await context.close();
  }
  {
    const context = await browser.newContext({
      viewport: { width: 1360, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    await page.goto(`${origin}?speed=60`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(20000);
    await page.screenshot({ path: resolve(media, 'overview-dark.png') });
    await context.close();
  }

  // Social preview: the SVG is rendered inside the app's page so it picks up the same fonts.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 640 } });
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const svg = readFileSync(resolve(media, 'social-preview.svg'), 'utf8');
    await page.evaluate((markup) => {
      document.body.innerHTML = markup;
      document.body.style.margin = '0';
      document.body.style.overflow = 'hidden';
    }, svg);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(media, 'social-preview.png') });
    await page.screenshot({ path: resolve(root, 'public/social-preview.png') });
    await context.close();
    console.log('social-preview.png');
  }
} finally {
  await browser?.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
