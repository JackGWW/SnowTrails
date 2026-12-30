import 'react-native-gesture-handler/jestSetup';
process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test';

jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  wrap: <T>(component: T) => component,
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  addBreadcrumb: jest.fn(),
}));
jest.mock('@amplitude/analytics-react-native', () => ({ init: jest.fn(), track: jest.fn() }));
jest.mock('posthog-react-native', () => {
  const passThrough = ({ children }: { children: unknown }) => children;
  return {
    __esModule: true,
    default: jest.fn(() => ({
      capture: jest.fn(),
      captureException: jest.fn(),
      addExceptionStep: jest.fn(),
      screen: jest.fn(async () => {}),
      setPersonProperties: jest.fn(),
      logger: { info: jest.fn(), warn: jest.fn() },
    })),
    PostHogProvider: passThrough,
    PostHogMaskView: passThrough,
  };
});
// Native code that only exists in a build.
jest.mock('expo-widgets', () => ({
  createLiveActivity: (name: string, layout: string) => ({
    name,
    layout,
    start: jest.fn(),
    getInstances: jest.fn(() => []),
  }),
}));
jest.mock('expo-sqlite', () => jest.requireActual('./src/test/sqlite'));
