import type Mapbox from '@rnmapbox/maps';
import { act, renderHook } from '@testing-library/react-native';
import { useMapCamera } from './useMapCamera';

jest.mock('@rnmapbox/maps', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

const position = { latitude: 44.52, longitude: -80.35 };

async function setUp() {
  const setCamera = jest.fn();
  const ref = { current: { setCamera } as unknown as Mapbox.Camera };
  const { result } = await renderHook(() => useMapCamera(ref));
  return { setCamera, camera: () => result.current };
}

test('moves the opening view to the user', async () => {
  const { camera, setCamera } = await setUp();
  camera().showUser(position, { isAnimated: false });
  expect(setCamera).toHaveBeenCalledWith(
    expect.objectContaining({
      centerCoordinate: [position.longitude, position.latitude],
      animationDuration: 0,
    })
  );
});

test.each<[string, (camera: ReturnType<typeof useMapCamera>) => void]>([
  ['touched', (camera) => camera.handleTouch()],
  ['set to follow the user', (camera) => camera.cycleMode(null)],
])('leaves the map alone once it has been %s', async (_, use) => {
  const { camera, setCamera } = await setUp();
  await act(async () => use(camera()));
  setCamera.mockClear();
  camera().showUser(position, { isAnimated: true });
  expect(setCamera).not.toHaveBeenCalled();
});
