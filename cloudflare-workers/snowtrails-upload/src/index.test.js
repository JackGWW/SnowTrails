import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import worker from './index.js';

const GPX = '<?xml version="1.0"?><gpx version="1.1"><name>Forêt</name></gpx>';
const START = Date.UTC(2026, 0, 10, 15);
const FILENAME = `2026/01/${START}-a1b2c3d4.gpx`;

let stored;
let isAllowed;
let env;
let background;
let reported;

beforeEach(() => {
  stored = new Map();
  isAllowed = true;
  background = [];
  reported = [];
  globalThis.fetch = async (url, { body }) => {
    reported.push({ url, ...JSON.parse(body) });
    return new Response('{}');
  };
  env = {
    API_KEY: 'secret',
    UPLOAD_LIMITER: { limit: async () => ({ success: isAllowed }) },
    SNOWTRAILS_BUCKET: {
      put: async (key, value, options) => {
        stored.set(key, { value, options });
        return { key };
      },
    },
  };
});

function upload(changes = {}, headers = {}) {
  const body = {
    filename: FILENAME,
    content: Buffer.from(GPX).toString('base64'),
    metadata: { distance: 1500, elevationGain: 20, duration: 60, app_version: '2.4.0' },
    ...changes,
  };
  return worker.fetch(
    new Request('https://example.com/upload', {
      method: 'POST',
      headers: { 'X-API-Key': 'secret', ...headers },
      body: JSON.stringify(body),
    }),
    env,
    { waitUntil: (promise) => background.push(promise) }
  );
}

test('stores a recording under its start time, byte for byte', async () => {
  assert.equal((await upload()).status, 200);
  const [[key, { value, options }]] = stored;
  assert.match(key, new RegExp(`^recordings/2026/01/${START}-[a-f0-9]{8}\\.gpx$`));
  assert.equal(new TextDecoder().decode(value), GPX);
  assert.equal(options.customMetadata.distance, '1500');
  assert.equal(options.customMetadata.platform, 'unknown');
});

test('sending the same filename twice does not overwrite the first upload', async () => {
  await upload();
  await upload();
  assert.equal(stored.size, 2);
  assert.ok(![...stored.keys()].some((key) => key.includes('a1b2c3d4')));
});

test('replaces an impossible start time with the current time', async () => {
  await upload({ filename: '2286/11/9999999999999-a1b2c3d4.gpx' });
  const [key] = stored.keys();
  assert.ok(key.startsWith(`recordings/${new Date().getUTCFullYear()}/`));
});

const rejected = [
  ['a wrong key', 401, {}, { 'X-API-Key': 'wrong' }],
  ['a path outside the expected format', 400, { filename: '../../secrets.gpx' }],
  ['content that is not base64', 400, { content: '%%%' }],
  ['content that is not GPX', 400, { content: Buffer.from('hello').toString('base64') }],
  ['missing metadata', 400, { metadata: undefined }],
  ['a recording over 10 MB', 413, { content: 'A'.repeat(14 * 1024 * 1024) }],
];
for (const [name, status, changes, headers] of rejected) {
  test(`rejects ${name}`, async () => {
    assert.equal((await upload(changes, headers)).status, status);
    assert.equal(stored.size, 0);
  });
}

test('rejects uploads over the rate limit', async () => {
  isAllowed = false;
  assert.equal((await upload()).status, 429);
  assert.equal(stored.size, 0);
});

test('fails closed if the API key has not been configured', async () => {
  delete env.API_KEY;
  assert.equal((await upload({}, { 'X-API-Key': 'undefined' })).status, 401);
});

test('tells PostHog about an upload, but not whose it was', async () => {
  env.POSTHOG_KEY = 'phc_test';
  await upload({}, { 'X-PostHog-Distinct-Id': 'user-1', 'X-PostHog-Session-Id': 'session-1' });
  await Promise.all(background);
  const [{ api_key, batch }] = reported;
  assert.equal(api_key, 'phc_test');
  assert.equal(batch.length, 1);
  assert.equal(batch[0].event, 'upload_handled');
  assert.match(batch[0].distinct_id, /^[0-9a-f-]{36}$/);
  assert.doesNotMatch(JSON.stringify(batch), /user-1|session-1/);
  assert.equal(batch[0].properties.status, 200);
  assert.equal(batch[0].properties.app_version, '2.4.0');
  assert.equal(batch[0].properties.size_kb, Math.round(Buffer.byteLength(GPX) / 1024));
});

test('reports a storage failure as an error', async () => {
  env.POSTHOG_KEY = 'phc_test';
  env.SNOWTRAILS_BUCKET.put = async () => {
    throw new Error('R2 is down');
  };
  const response = await upload();
  assert.equal(response.status, 500);
  await Promise.all(background);
  const [{ batch }] = reported;
  assert.deepEqual(
    batch.map(({ event }) => event),
    ['upload_handled', '$exception']
  );
  assert.equal(batch[1].properties.$exception_list[0].value, 'R2 is down');
});

test('requests that are turned away at the door are not sent to PostHog', async () => {
  env.POSTHOG_KEY = 'phc_test';
  await upload({}, { 'X-API-Key': 'wrong' });
  isAllowed = false;
  await upload();
  assert.equal(background.length, 0);
});

test('an upload still works when PostHog is down or has no key', async () => {
  assert.equal((await upload()).status, 200);
  env.POSTHOG_KEY = 'phc_test';
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  assert.equal((await upload()).status, 200);
  await Promise.all(background);
  assert.equal(stored.size, 2);
});
