import * as Location from 'expo-location';
import { startTracking } from './LocationTracker';

jest.mock('expo-location', () => ({
  ...jest.requireActual('expo-location'),
  startLocationUpdatesAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({ isTaskDefined: () => true }));
jest.mock('./telemetry', () => ({ log: jest.fn(), reportError: jest.fn() }));

test('avoids the settings that let iOS suspend the app while recording', async () => {
  expect(await startTracking()).toBe(true);
  const options = jest.mocked(Location.startLocationUpdatesAsync).mock.calls[0]![1]!;
  expect(options).not.toHaveProperty('distanceInterval');
  expect(options).toMatchObject({
    accuracy: Location.Accuracy.Highest,
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: false,
  });
});
