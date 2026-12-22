jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  wrap: <T>(component: T) => component,
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  addBreadcrumb: jest.fn(),
}));
jest.mock('expo-sqlite', () => jest.requireActual('./src/test/sqlite'));
