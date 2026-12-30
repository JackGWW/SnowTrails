/**
 * Exports the app icon, the splash screen's logo and Android's notification icon from the drawings
 * in assets/logo, and puts the icon's walker on the iPhone's lock screen card. Run it again after
 * changing one, with the path to Chrome if it isn't in the usual place:
 *
 *   node scripts/export_logo.mjs [chrome]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ASSETS = path.resolve(import.meta.dirname, '../assets');
const CARD = path.resolve(ASSETS, '../src/components/recordings/HikeActivity.tsx');
const CHROME = process.argv[2] ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZE = 1024;
/** Every drawing is SIZE pixels wide, and exported at this scale. */
const EXPORTS = {
  'icon.svg': { output: 'icon.png', scale: 1 },
  'iconForeground.svg': { output: 'icon_foreground.png', scale: 1 },
  'splashLogo.svg': { output: 'splashLogo.png', scale: 1 },
  'notificationIcon.svg': { output: 'notificationIcon.png', scale: 96 / SIZE },
};

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'snowtrails-logo-'));
function draw(svg, size, output) {
  const page = path.join(folder, 'drawing.html');
  fs.writeFileSync(page, `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  execFileSync(
    CHROME,
    [
      '--headless',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      '--force-device-scale-factor=1',
      `--user-data-dir=${path.join(folder, 'profile')}`,
      `--window-size=${size},${size}`,
      `--screenshot=${output}`,
      `file://${page}`,
    ],
    { stdio: 'ignore' }
  );
}

const readDrawing = (name) => fs.readFileSync(path.join(ASSETS, 'logo', name), 'utf8');
for (const [drawing, { output, scale }] of Object.entries(EXPORTS)) {
  draw(readDrawing(drawing), SIZE * scale, path.join(ASSETS, output));
  console.log(`Wrote assets/${output}`);
}

// The card can't load files, so its code holds the picture. It is shown 20 points wide.
const walker = readDrawing('icon.svg')
  .replace(/<rect [^>]*fill="#1877F2"\/>/, '')
  .replace('viewBox="0 0 1024 1024"', 'viewBox="94 113 780 780"');
const picture = path.join(folder, 'walker.png');
draw(walker, 60, picture);
const code = fs.readFileSync(CARD, 'utf8');
fs.writeFileSync(
  CARD,
  code.replace(/data:image\/png;base64,[^']*/, `data:image/png;base64,${fs.readFileSync(picture, 'base64')}`)
);
console.log('Wrote the walker into HikeActivity.tsx');
fs.rmSync(folder, { recursive: true });
