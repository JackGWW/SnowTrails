import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import App from './App';

const mockSeen: {
  intro?: { onDone: () => void };
  loading?: { isOverIntro: boolean; isDone: boolean; onIntroCovered: () => void; onGone: () => void };
  map?: { isUncovered: boolean; onReady: () => void };
} = {};

jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: jest.requireActual('react-native').View,
}));
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(async () => {}) },
}));
jest.mock('./src/services/recording', () => ({}));
jest.mock('./src/services/hikeReminders', () => ({ subscribeToReminderTaps: () => () => {} }));
jest.mock('./src/components/map', () => ({ toastConfig: {} }));
jest.mock('./src/services/guide', () => ({
  guide: { subscribe: () => () => {}, getState: () => ({ viewed: null }) },
}));
jest.mock('./src/components/routes/RoutesScreen', () => () => null);
jest.mock('./src/components/intro/IntroSlider', () => {
  const { View } = jest.requireActual('react-native');
  return function Mock(props: object) {
    Object.assign(mockSeen, { intro: props });
    return <View testID="intro" />;
  };
});
jest.mock('./src/components/loading/LoadingScreen', () => {
  const { View } = jest.requireActual('react-native');
  return function Mock(props: object) {
    Object.assign(mockSeen, { loading: props });
    return <View testID="loading" />;
  };
});
jest.mock('./src/components/LiveMap', () => {
  const { View } = jest.requireActual('react-native');
  return function Mock(props: object) {
    Object.assign(mockSeen, { map: props });
    return <View testID="map" />;
  };
});

/** What is mounted, whether or not something covers it. */
const getShown = () =>
  ['intro', 'loading', 'map'].filter((id) =>
    screen.queryByTestId(id, { includeHiddenElements: true })
  );

test('goes from the intro to the map, one covering the other', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValue(null);
  await render(<App />);
  expect(getShown()).toEqual(['intro']);

  await act(async () => mockSeen.intro!.onDone());
  expect(getShown()).toEqual(['intro', 'loading']);
  expect(mockSeen.loading!.isOverIntro).toBe(true);

  await act(async () => mockSeen.loading!.onIntroCovered());
  expect(getShown()).toEqual(['loading', 'map']);
  expect(mockSeen.loading).toMatchObject({ isOverIntro: false, isDone: false });
});

test('takes the loading screen away once the map is ready', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValue('true');
  await render(<App />);
  expect(getShown()).toEqual(['loading', 'map']);
  expect(screen.queryByTestId('map')).toBeNull(); // Hidden from screen readers.

  await act(async () => mockSeen.map!.onReady());
  expect(mockSeen.loading!.isDone).toBe(true);
  expect(mockSeen.map!.isUncovered).toBe(false);
  expect(screen.getByTestId('map')).toBeOnTheScreen();

  await act(async () => mockSeen.loading!.onGone());
  expect(getShown()).toEqual(['map']);
  expect(mockSeen.map!.isUncovered).toBe(true);
});
