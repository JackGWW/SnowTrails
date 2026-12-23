import { act, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import LoadingScreen from './LoadingScreen';

jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('expo-splash-screen', () => ({ setOptions: jest.fn(), hideAsync: jest.fn() }));

const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const onIntroCovered = jest.fn();
const build = (props: { isDone?: boolean; isOverIntro?: boolean } = {}) => (
  <LoadingScreen isDone={false} isOverIntro={false} onIntroCovered={onIntroCovered} {...props} />
);
const loadingScreen = () => screen.queryByTestId('loading-screen');

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('opens up and goes away once the map is ready, without blocking it', async () => {
  await render(build());
  await wait(1000);
  expect(screen.getByLabelText('Loading map')).toBeOnTheScreen();

  await screen.rerender(build({ isDone: true }));
  expect(loadingScreen()).toHaveProp('pointerEvents', 'none');
  await wait(600);
  expect(loadingScreen()).toBeNull();
});

test('hides the splash screen even if the logo never loads', async () => {
  await render(build());
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  await wait(1100);
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
});

test('covers the intro before the map takes its place', async () => {
  await render(build({ isOverIntro: true }));
  await wait(1000);
  expect(onIntroCovered).not.toHaveBeenCalled();
  await wait(300);
  expect(onIntroCovered).toHaveBeenCalledTimes(1);

  await screen.rerender(build());
  await screen.rerender(build({ isDone: true }));
  await wait(600);
  expect(loadingScreen()).toBeNull();
});
