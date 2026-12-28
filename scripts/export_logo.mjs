/**
 * Exports the app icon, the splash screen's logo and Android's notification icon from the drawings in assets/logo. Run it again
 * after changing one, with the path to Chrome if it isn't in the usual place:
 *
 *   node scripts/export_logo.mjs [chrome]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ASSETS = path.resolve(import.meta.dirname, '../assets');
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
for (const [drawing, { output, scale }] of Object.entries(EXPORTS)) {
  const svg = fs.readFileSync(path.join(ASSETS, 'logo', drawing), 'utf8');
  const page = path.join(folder, `${drawing}.html`);
  fs.writeFileSync(page, `<style>body{margin:0}svg{display:block;width:${SIZE * scale}px;height:${SIZE * scale}px}</style>${svg}`);
  execFileSync(
    CHROME,
    [
      '--headless',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      '--force-device-scale-factor=1',
      `--user-data-dir=${path.join(folder, 'profile')}`,
      `--window-size=${SIZE * scale},${SIZE * scale}`,
      `--screenshot=${path.join(ASSETS, output)}`,
      `file://${page}`,
    ],
    { stdio: 'ignore' }
  );
  console.log(`Wrote assets/${output}`);
}
fs.rmSync(folder, { recursive: true });
