/**
 * Builds the App Store and Google Play images from the pictures in store/source. Run it again after
 * changing a caption or a screen, on a Mac, with the path to Chrome if it isn't in the usual place:
 *
 *   node scripts/build_store_images.mjs [chrome]
 *
 * The screenshots are windows onto one long picture of the hill, so it carries on from each to the
 * next. See store/README.md for where the pictures come from.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE = path.join(ROOT, 'store/source');
const CHROME = process.argv[2] ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** In the order that they are shown. Most people only see the first three. */
const SCREENS = [
  { name: 'live', caption: ['Always know which', 'trail you’re on'] },
  { name: 'trail', caption: ['Check the climb', 'before you commit'] },
  { name: 'offline', caption: ['Every trail, even', 'without a signal'] },
  { name: 'steep', caption: ['See where it', 'gets steep'] },
  { name: 'record', caption: ['Record your', 'own route'] },
  { name: 'history', caption: ['Look back on', 'every outing'] },
];

const APPLE = 'store/apple/screenshot/en-CA';
const GOOGLE = 'store/google/en-CA/images';
const IPHONE = { screens: 'ios', aspect: 2868 / 1320, corner: 0.135 };
const ANDROID = { screens: 'android', aspect: 2856 / 1280, corner: 0.1 };

/** `phone` is the width of the phone's screen, and `top` is where the phone starts. */
const SETS = [
  { folder: `${APPLE}/APP_IPHONE_67`, width: 1320, height: 2868, phone: 976, top: 560, text: 111, hill: 'hillTall', device: IPHONE },
  { folder: `${APPLE}/APP_IPHONE_65`, width: 1284, height: 2778, phone: 945, top: 542, text: 108, hill: 'hillTall', device: IPHONE },
  { folder: `${APPLE}/APP_IPHONE_55`, width: 1242, height: 2208, phone: 780, top: 432, text: 101, hill: 'hillShort', device: IPHONE },
  { folder: `${GOOGLE}/phoneScreenshots`, width: 1440, height: 2560, phone: 882, top: 508, text: 111, hill: 'hillShort', device: ANDROID },
];

/** Leaves out a phone that has no captures yet. */
const hasScreens = ({ device }) =>
  SCREENS.every(({ name }) => fs.existsSync(path.join(SOURCE, device.screens, `${name}.webp`)));

const url = (file) => `url("file://${file}")`;
const source = (file) => path.join(SOURCE, file);

const FONTS = [
  ['ExtraBold', 800],
  ['Bold', 700],
]
  .map(
    ([name, weight]) =>
      `@font-face{font-family:Park;font-weight:${weight};src:${url(path.join(ROOT, `assets/fonts/NationalPark-${name}.ttf`))}}`
  )
  .join('');

function getScreenshotPage({ width, height, phone, top, text, hill, device }, { name, caption }, index) {
  const bezel = Math.round(phone * 0.024);
  const corner = Math.round(phone * device.corner);
  const left = (width - phone) / 2 - bezel;
  const camera =
    device === IPHONE
      ? { width: phone * 0.285, height: phone * 0.084, top: phone * 0.0318 }
      : { width: phone * 0.056, height: phone * 0.056, top: phone * 0.032 };
  return `<style>${FONTS}
    * { box-sizing: border-box; margin: 0 }
    body { position: relative; width: ${width}px; height: ${height}px; overflow: hidden;
      background: ${url(source(`${hill}.webp`))} ${-index * width}px 0 / ${width * SCREENS.length}px ${height}px }
    h1 { position: absolute; left: ${left + bezel * 0.4}px; bottom: ${height - top + text * 0.5}px;
      font: 800 ${text}px/1.03 Park; letter-spacing: -0.012em; color: #fff; white-space: nowrap }
    .phone { position: absolute; left: ${left}px; top: ${top}px; padding: ${bezel}px;
      border-radius: ${corner + bezel}px; background: #0c1720;
      box-shadow: inset 0 0 0 ${bezel * 0.14}px #6b7d8b, inset 0 0 0 ${bezel * 0.32}px #1c2a36,
        0 ${bezel * 0.6}px ${bezel * 1.6}px rgba(14, 40, 70, 0.34),
        0 ${bezel * 2.4}px ${bezel * 5}px rgba(14, 40, 70, 0.36) }
    .phone img { display: block; width: ${phone}px; height: ${phone * device.aspect}px; border-radius: ${corner}px }
    .camera { position: absolute; left: ${bezel + (phone - camera.width) / 2}px; top: ${bezel + camera.top}px;
      width: ${camera.width}px; height: ${camera.height}px; border-radius: ${camera.height}px; background: #000 }
    </style><h1>${caption.join('<br>')}</h1>
    <div class="phone"><img src="file://${source(`${device.screens}/${name}.webp`)}"><div class="camera"></div></div>`;
}

/** Google Play's banner. The walker comes from the app icon, without its background. */
function getBannerPage() {
  const walker = fs
    .readFileSync(path.join(ROOT, 'assets/logo/icon.svg'), 'utf8')
    .replace(/<rect width="1024" height="1024" fill="#1877F2"\/>/, '')
    .replace('viewBox="0 0 1024 1024"', 'viewBox="140 100 730 800"');
  return `<style>${FONTS}
    * { margin: 0 }
    body { position: relative; width: 1024px; height: 500px; overflow: hidden; color: #fff; font-family: Park;
      background: ${url(source('hillBanner.webp'))} 0 0 / 100% 100% }
    svg { position: absolute; left: 70px; top: 54px; height: 148px }
    h1 { position: absolute; left: 222px; top: 58px; font-weight: 800; font-size: 92px; line-height: 1; letter-spacing: -0.015em }
    p { position: absolute; left: 226px; top: 158px; font-weight: 700; font-size: 29px; line-height: 1.2 }
    </style>${walker}<h1>SnowTrails</h1><p>Snowshoe trails, live on your phone</p>`;
}

const images = [
  { file: `${GOOGLE}/featureGraphic.png`, width: 1024, height: 500, page: getBannerPage() },
  ...SETS.filter(hasScreens).flatMap((set) =>
    SCREENS.map((screen, index) => ({
      file: `${set.folder}/${index + 1}-${screen.name}.jpg`,
      width: set.width,
      height: set.height,
      page: getScreenshotPage(set, screen, index),
    }))
  ),
];

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'snowtrails-store-'));

/** Chrome can hang on its way out, so this stops it once it says that the image is saved. */
function takeScreenshot(args) {
  return new Promise((resolve, reject) => {
    const chrome = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60_000 });
    let output = '';
    let isSaved = false;
    chrome.stderr.on('data', (data) => {
      output += data;
      if (!isSaved && output.includes('bytes written to file')) {
        isSaved = true;
        chrome.kill('SIGKILL');
      }
    });
    chrome.on('error', reject);
    chrome.on('exit', () =>
      isSaved ? resolve() : reject(new Error(`Chrome didn't save the image.\n${output}`))
    );
  });
}

async function build({ file, width, height, page }, id) {
  const html = path.join(temporary, `${id}.html`);
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8">${page}`);
  fs.mkdirSync(path.join(ROOT, path.dirname(file)), { recursive: true });
  const png = path.join(temporary, `${id}.png`);
  await takeScreenshot([
    '--headless',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--user-data-dir=${path.join(temporary, `profile-${id}`)}`,
    `--window-size=${width},${height}`,
    `--screenshot=${png}`,
    `file://${html}`,
  ]);
  if (file.endsWith('.jpg')) {
    // A third of the size of a PNG. Chrome can save a JPEG itself, but blurs the small text.
    const options = ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92'];
    execFileSync('sips', [...options, png, '--out', path.join(ROOT, file)], { stdio: 'ignore' });
  } else {
    fs.copyFileSync(png, path.join(ROOT, file));
  }
  console.log(`Wrote ${file}`);
}

const queue = [...images.entries()];
const work = async () => {
  for (let next = queue.shift(); next; next = queue.shift()) await build(next[1], next[0]);
};
await Promise.all(Array.from({ length: 4 }, work));
fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
