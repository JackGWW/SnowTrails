/**
 * Exports the app icon and the splash screen's logo from the drawings in assets/logo. Run it again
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
const EXPORTS = {
  'icon.svg': 'icon.png',
  'iconForeground.svg': 'icon_foreground.png',
  'splashLogo.svg': 'splashLogo.png',
};

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'snowtrails-logo-'));
for (const [drawing, output] of Object.entries(EXPORTS)) {
  const svg = fs.readFileSync(path.join(ASSETS, 'logo', drawing), 'utf8');
  const page = path.join(folder, `${drawing}.html`);
  fs.writeFileSync(page, `<style>body{margin:0}svg{display:block}</style>${svg}`);
  execFileSync(
    CHROME,
    [
      '--headless',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      '--force-device-scale-factor=1',
      `--user-data-dir=${path.join(folder, 'profile')}`,
      `--window-size=${SIZE},${SIZE}`,
      `--screenshot=${path.join(ASSETS, output)}`,
      `file://${page}`,
    ],
    { stdio: 'ignore' }
  );
  console.log(`Wrote assets/${output}`);
}
fs.rmSync(folder, { recursive: true });
