import { coordinateAt, START_TIME } from '../test/fixtures';
import { uploadRecording } from './RecordingUploadService';
import { reportError, track } from './telemetry';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'a1b2c3d4-0000' }));
jest.mock('./telemetry', () => ({
  reportError: jest.fn(),
  track: jest.fn(),
}));

const route = {
  coordinates: [coordinateAt(0), coordinateAt(10)],
  startedAt: START_TIME,
  stats: { distance: 10, elevationGain: 0, elapsedTime: 10 },
};
const fetchMock = jest.spyOn(globalThis, 'fetch');
beforeEach(() => jest.clearAllMocks());

test('reports a finished upload', async () => {
  fetchMock.mockResolvedValue({ ok: true, status: 200 } as Response);
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith('recording_uploaded', {
    duration_ms: expect.any(Number),
    size_kb: expect.any(Number),
  });
  expect(reportError).not.toHaveBeenCalled();
});

test('uploads are anonymous, and reports do not name the stored file', async () => {
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  await uploadRecording(route);
  expect(Object.keys(fetchMock.mock.lastCall?.[1]?.headers ?? {})).toEqual([
    'Content-Type',
    'X-API-Key',
  ]);
  expect(JSON.stringify(jest.mocked(reportError).mock.lastCall)).not.toContain(String(START_TIME));
});

test('reports why the server refused an upload', async () => {
  fetchMock.mockResolvedValue({
    ok: false,
    status: 429,
    text: async () => 'Too many uploads',
  } as Response);
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith(
    'recording_upload_failed',
    expect.objectContaining({ status: 429, is_timeout: false })
  );
  expect(reportError).toHaveBeenCalledTimes(1);
});

test('reports an upload that never reached the server', async () => {
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith(
    'recording_upload_failed',
    expect.objectContaining({ status: null })
  );
});
