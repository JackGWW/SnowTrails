import express from 'express';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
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

/** Passes errors from async handlers to Express, which version 4 doesn't do by itself. */
const handle = (handler) => (req, res, next) => handler(req, res, next).catch(next);

/** Returns what is wrong with a trails file, or null if it is safe to save. */
function findProblem(xml) {
  if (typeof xml !== 'string') return 'expected a GPX body';
  const result = XMLValidator.validate(xml);
  if (result !== true) return `not valid XML: ${result.err.msg} (line ${result.err.line})`;
  const { gpx } = new XMLParser().parse(xml);
  if (!gpx?.trk) return 'the file has no trails in it';
  return null;
}

app.get('/api/master', handle(async (_req, res) => {
  const xml = await fs.readFile(TRAILS_PATH, 'utf-8');
  res.type('application/gpx+xml').send(xml);
}));

app.put('/api/master', handle(async (req, res) => {
  const xml = req.body;
  const problem = findProblem(xml);
  if (problem) return res.status(400).json({ error: problem });
  // Atomic write: temp file in same dir, then rename
  const tmp = `${TRAILS_PATH}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, xml, 'utf-8');
  await fs.rename(tmp, TRAILS_PATH);
  // Verify by reading back
  const written = await fs.readFile(TRAILS_PATH, 'utf-8');
  res.json({ ok: true, bytes: written.length, matches: written === xml });
}));

app.get('/api/recordings', handle(async (_req, res) => {
  // Per-season aggregated files only; ignore the YYYY/MM/ per-recording staging dirs.
  let entries;
  try {
    entries = await fs.readdir(RECORDINGS_DIR, { withFileTypes: true });
  } catch (err) {
    // Recordings aren't in git, so a fresh clone has none.
    if (err.code === 'ENOENT') return res.json([]);
    throw err;
  }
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
}));

app.put('/api/draft', handle(async (req, res) => {
  const xml = req.body;
  if (typeof xml !== 'string') return res.status(400).json({ error: 'expected gpx body' });
  await fs.writeFile(DRAFT_PATH, xml, 'utf-8');
  res.json({ ok: true });
}));

app.get('/api/draft', handle(async (_req, res) => {
  try {
    const xml = await fs.readFile(DRAFT_PATH, 'utf-8');
    res.type('application/gpx+xml').send(xml);
  } catch (err) {
    if (err.code === 'ENOENT') return res.status(404).end();
    throw err;
  }
}));

app.delete('/api/draft', handle(async (_req, res) => {
  try {
    await fs.unlink(DRAFT_PATH);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  res.json({ ok: true });
}));

app.get('/api/diff', (_req, res) => {
  execFile('git', ['diff', '--', 'data/Trails.gpx'], { cwd: REPO_ROOT, maxBuffer: 50 * 1024 * 1024 }, (err, stdout) => {
    if (err) return res.status(500).json({ error: err.message });
    res.type('text/plain').send(stdout);
  });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const PORT = 5174;
// Only this computer can connect, because the server can overwrite the trails file.
app.listen(PORT, '127.0.0.1', () => {
  console.log(`snowtrails-editor server on http://localhost:${PORT}`);
  console.log(`  master: ${TRAILS_PATH}`);
  console.log(`  recordings: ${RECORDINGS_DIR}`);
});
