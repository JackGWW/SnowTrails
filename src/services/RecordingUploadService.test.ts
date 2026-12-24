import Storage from 'expo-sqlite/kv-store';
import { coordinateAt, START_TIME } from '../test/fixtures';
import { uploadPending, uploadRecording } from './RecordingUploadService';
import { reportError, track } from './telemetry';

const mockStored = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getAllKeysAsync: async () => [...mockStored.keys()],
    getItemAsync: async (key: string) => mockStored.get(key) ?? null,
    setItemAsync: jest.fn(async (key: string, value: string) => void mockStored.set(key, value)),
    removeItemAsync: async (key: string) => mockStored.delete(key),
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'a1b2c3d4-0000' }));
jest.mock('./telemetry', () => ({
  reportError: jest.fn(),
  track: jest.fn(),
}));

const routeAt = (startedAt: number) => ({
  coordinates: [coordinateAt(0), coordinateAt(10)],
  startedAt,
  stats: { distance: 10, elevationGain: 0, elapsedTime: 10 },
});
const route = routeAt(START_TIME);
const nextRoute = routeAt(START_TIME + 1000);

const fetchMock = jest.spyOn(globalThis, 'fetch');
const accept = async () => ({ ok: true, status: 200 }) as Response;
const refuse = (status: number) => async () =>
  ({ ok: false, status, text: async () => 'No' }) as Response;
const loseSignal = async () => {
  throw new TypeError('Network request failed');
};
const getBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body));

beforeEach(() => {
  jest.clearAllMocks();
  mockStored.clear();
  // Something else that is kept in the same place.
  mockStored.set('saved-map', 'trails-1');
});

test('uploads a route once', async () => {
  fetchMock.mockImplementation(accept);
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith('recording_uploaded', {
    duration_ms: expect.any(Number),
    size_kb: expect.any(Number),
  });
  expect(reportError).not.toHaveBeenCalled();

  await uploadPending();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect([...mockStored.keys()]).toEqual(['saved-map']);
});

test('without a signal, keeps the whole route and uploads it later', async () => {
  fetchMock.mockImplementation(loseSignal);
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith(
    'recording_upload_failed',
    expect.objectContaining({ status: null, will_retry: true })
  );
  expect(reportError).not.toHaveBeenCalled();

  fetchMock.mockImplementation(accept);
  await uploadPending();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(getBody(1)).toEqual(getBody(0));
  expect([...mockStored.keys()]).toEqual(['saved-map']);
});

test('without a signal, tries only one of the routes', async () => {
  fetchMock.mockImplementation(loseSignal);
  await uploadRecording(route);
  await uploadRecording(nextRoute);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  fetchMock.mockImplementation(accept);
  await uploadPending();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect([...mockStored.keys()]).toEqual(['saved-map']);
});

test.each([429, 500])('keeps a route after status %d, and carries on with the others', async (status) => {
  fetchMock.mockImplementation(refuse(status));
  await uploadRecording(route);
  expect(reportError).toHaveBeenCalledTimes(1);

  fetchMock.mockImplementationOnce(refuse(status)).mockImplementation(accept);
  await uploadRecording(nextRoute);
  expect([...mockStored.keys()]).toEqual(['saved-map', `pending-upload:${START_TIME}`]);
});

test('gives up on a route that the server will never take', async () => {
  fetchMock.mockImplementation(refuse(413));
  await uploadRecording(route);
  expect(track).toHaveBeenCalledWith(
    'recording_upload_failed',
    expect.objectContaining({ status: 413, will_retry: false })
  );
  expect(reportError).toHaveBeenCalledTimes(1);
  expect([...mockStored.keys()]).toEqual(['saved-map']);
});

test('overlapping runs do not upload a route twice', async () => {
  fetchMock.mockImplementation(accept);
  await Promise.all([uploadRecording(route), uploadPending(), uploadPending()]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('still tries once if the route cannot be kept', async () => {
  jest.mocked(Storage.setItemAsync).mockRejectedValueOnce(new Error('disk full'));
  fetchMock.mockImplementation(accept);
  await uploadRecording(route);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(reportError).toHaveBeenCalledTimes(1);
});

test('uploads are anonymous, and reports do not name the stored file', async () => {
  fetchMock.mockImplementation(refuse(500));
  await uploadRecording(route);
  expect(Object.keys(fetchMock.mock.lastCall?.[1]?.headers ?? {})).toEqual([
    'Content-Type',
    'X-API-Key',
  ]);
  expect(JSON.stringify(jest.mocked(reportError).mock.lastCall)).not.toContain(String(START_TIME));
});
