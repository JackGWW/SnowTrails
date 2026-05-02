import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const TRAILS_PATH = path.join(REPO_ROOT, 'data', 'Trails.gpx');
const DRAFT_PATH = path.join(REPO_ROOT, 'data', 'Trails.draft.gpx');
const RECORDINGS_DIR = path.join(REPO_ROOT, 'data', 'recordings');

const app = express();
app.use(express.text({ type: ['application/gpx+xml', 'application/xml', 'text/xml'], limit: '50mb' }));
app.use(express.json({ limit: '5mb' }));

app.get('/api/master', async (_req, res) => {
  const xml = await fs.readFile(TRAILS_PATH, 'utf-8');
  res.type('application/gpx+xml').send(xml);
});

app.put('/api/master', async (req, res) => {
  const xml = req.body;
  if (typeof xml !== 'string' || xml.length < 100) {
    return res.status(400).json({ error: 'expected gpx body' });
  }
  // Atomic write: temp file in same dir, then rename
  const tmp = `${TRAILS_PATH}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, xml, 'utf-8');
  await fs.rename(tmp, TRAILS_PATH);
  // Verify by reading back
  const written = await fs.readFile(TRAILS_PATH, 'utf-8');
  res.json({ ok: true, bytes: written.length, matches: written === xml });
});

app.get('/api/recordings', async (_req, res) => {
  // Per-season aggregated files only; ignore the YYYY/MM/ per-recording staging dirs.
  const entries = await fs.readdir(RECORDINGS_DIR, { withFileTypes: true });
  const seasons = await Promise.all(
    entries
      .filter((e) => e.isFile() && /^season_.*\.gpx$/.test(e.name))
      .sort((a, b) => b.name.localeCompare(a.name))
      .map(async (e) => {
        const filePath = path.join(RECORDINGS_DIR, e.name);
        const xml = await fs.readFile(filePath, 'utf-8');
        return {
          id: e.name.replace(/\.gpx$/, '').replace(/^season_/, ''),
          name: e.name,
          xml,
        };
      })
  );
  res.json(seasons);
});

app.put('/api/draft', async (req, res) => {
  const xml = req.body;
  if (typeof xml !== 'string') return res.status(400).json({ error: 'expected gpx body' });
  await fs.writeFile(DRAFT_PATH, xml, 'utf-8');
  res.json({ ok: true });
});

app.get('/api/draft', async (_req, res) => {
  try {
    const xml = await fs.readFile(DRAFT_PATH, 'utf-8');
    res.type('application/gpx+xml').send(xml);
  } catch (err) {
    if (err.code === 'ENOENT') return res.status(404).end();
    throw err;
  }
});

app.delete('/api/draft', async (_req, res) => {
  try {
    await fs.unlink(DRAFT_PATH);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  res.json({ ok: true });
});

app.get('/api/diff', async (_req, res) => {
  execFile('git', ['diff', '--', 'data/Trails.gpx'], { cwd: REPO_ROOT, maxBuffer: 50 * 1024 * 1024 }, (err, stdout) => {
    if (err) return res.status(500).json({ error: err.message });
    res.type('text/plain').send(stdout);
  });
});

const PORT = 5174;
app.listen(PORT, () => {
  console.log(`snowtrails-editor server on http://localhost:${PORT}`);
  console.log(`  master: ${TRAILS_PATH}`);
  console.log(`  recordings: ${RECORDINGS_DIR}`);
});
