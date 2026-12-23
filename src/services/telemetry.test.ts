import * as Sentry from '@sentry/react-native';
import PostHog from 'posthog-react-native';
import { posthog, reportError, track } from './telemetry';

const sentryOptions = jest.mocked(Sentry.init).mock.calls[0]![0];
const posthogOptions = jest.mocked(PostHog).mock.calls[0]![1];
const startupPersonProperties = jest.mocked(posthog!.setPersonProperties).mock.calls[0];

test('an event is sent, and is there to explain a later error', () => {
  track('map_3d_toggled', { is_3d: true });
  expect(posthog?.capture).toHaveBeenCalledWith('map_3d_toggled', { is_3d: true });
  expect(posthog?.addExceptionStep).toHaveBeenCalledWith('map_3d_toggled', { is_3d: true });
  expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
    expect.objectContaining({ message: 'map_3d_toggled' })
  );
});

test('every event and user is labelled with the environment, to keep development out of charts', () => {
  const beforeSend = posthogOptions?.before_send;
  if (typeof beforeSend !== 'function') throw new Error('Expected one before_send function');
  expect(beforeSend({ event: 'Application Installed' })?.properties).toMatchObject({
    environment: 'development',
    update_id: expect.any(String),
  });
  expect(beforeSend({ event: 'x', properties: { is_3d: true } })?.properties).toMatchObject({
    environment: 'development',
    is_3d: true,
  });
  expect(startupPersonProperties).toEqual([{ environment: 'development' }]);
});

test('a caught error goes to both PostHog and Sentry', () => {
  const error = new Error('disk full');
  reportError(error, { service: 'recording', operation: 'save', attempt: 2 });
  expect(posthog?.captureException).toHaveBeenCalledWith(error, {
    service: 'recording',
    operation: 'save',
    attempt: 2,
  });
  expect(Sentry.captureException).toHaveBeenCalledWith(error, {
    tags: { service: 'recording', operation: 'save' },
    extra: { attempt: 2 },
  });
});

test('PostHog gets unhandled rejections from Sentry, because only one of them can listen', () => {
  const autocapture = posthogOptions?.errorTracking?.autocapture;
  expect(autocapture).toMatchObject({ unhandledRejections: false });

  const send = (type: string, originalException: Error) =>
    sentryOptions.beforeSend?.(
      { type: undefined, exception: { values: [{ mechanism: { type } }] } },
      { originalException }
    );
  jest.mocked(posthog!.captureException).mockClear();
  const rejection = new Error('rejected');
  expect(send('onunhandledrejection', rejection)).toBeTruthy();
  expect(send('generic', new Error('PostHog has this one already'))).toBeTruthy();
  expect(jest.mocked(posthog!.captureException).mock.calls).toEqual([
    [rejection, { is_unhandled_rejection: true }],
  ]);
});

test('without a key, the app runs and errors still reach Sentry', () => {
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  const warn = jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.EXPO_PUBLIC_POSTHOG_KEY;
  jest.isolateModules(() => {
    const telemetry = jest.requireActual<typeof import('./telemetry')>('./telemetry');
    expect(telemetry.posthog).toBeNull();
    telemetry.track('recording_started');
    telemetry.log('info', 'Hello');
    telemetry.trackScreen('Live Map');
    telemetry.reportError(new Error('x'), { service: 'a', operation: 'b' });
  });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('EXPO_PUBLIC_POSTHOG_KEY'));
  process.env.EXPO_PUBLIC_POSTHOG_KEY = key;
  warn.mockRestore();
});
