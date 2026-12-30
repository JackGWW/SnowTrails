/**
 * Everything the app reports about itself: product events, errors and logs. PostHog gets all of it,
 * Sentry gets the errors, and Amplitude only counts launches.
 *
 * Never send coordinates or recording names from here. PostHog does see the screen, though: session
 * replay records the map, with the user on it.
 */
import * as Amplitude from '@amplitude/analytics-react-native';
import * as Sentry from '@sentry/react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import PostHog, { type LogAttributes } from 'posthog-react-native';
import type { LocationMode, RecordingSession } from '../types';
import type { RouteProperties } from '../utils/routeProperties';
import type { RouteLevel } from '../utils/trailNetwork';
import type { HikeEnd } from './HikeWatch';

const SERVICE_NAME = 'snowtrails-app';

/** Roughly when the app's own code began to run. Compare it with `performance.now()`. */
export const startedAt = performance.now();

/** How a recording went, including how well the phone delivered locations for it. */
export type RecordingProperties = RouteProperties & {
  point_count: number;
  /** Locations from the phone since the recording started, or since the app last restarted. */
  sample_count: number;
  average_accuracy_m: number | null;
  /** Also grows while the user stands still, because phones only report movement. */
  longest_gap_s: number;
  was_recovered: boolean;
  /** Negative if the phone was charging. Null if unknown, or if the app restarted part-way. */
  battery_used_percent: number | null;
};

/** What is worth knowing about a user when comparing one group of them with another. */
export type UserProperties = { recording_count: number } | { has_location_permission: boolean };

/** Every event the app sends, with its properties. Renaming one breaks the charts that use it. */
export type TelemetryEvents = {
  /** The OS also starts the app in the background, to deliver locations. */
  app_ready: { duration_ms: number; is_first_launch: boolean; is_in_background: boolean };
  intro_slide_viewed: { slide: string };
  intro_completed: undefined;

  map_loaded: { duration_ms: number };
  map_load_failed: { duration_ms: number };
  /** The map was shown before it had loaded. It can still load after this. */
  map_load_timed_out: { duration_ms: number; has_failed: boolean };
  /** The map around the trails is now on the phone. Happens once, unless its settings change. */
  offline_map_saved: { duration_ms: number; size_kb: number };
  location_permission_checked: { is_granted: boolean; can_ask_again: boolean };
  location_found: { duration_ms: number; is_on_map: boolean };
  location_mode_changed: { mode: LocationMode };
  /** They asked to be followed, but aren't at the park. */
  location_follow_refused: undefined;
  location_settings_opened: undefined;
  /** Only the first time after the app starts, because one look around takes many gestures. */
  live_map_moved: undefined;
  trail_map_zoomed: { gesture: 'pinch' | 'double-tap'; zoom: number };
  map_3d_toggled: { is_3d: boolean };
  trail_viewed: { trail_id: string; trail_name: string };
  paper_map_opened: undefined;

  /** Null when the filter was cleared. */
  routes_filtered: { level: RouteLevel | null };
  routes_place_chosen: { place: string };
  route_viewed: { route_id: string; from: 'list' | 'map' };
  route_reversed: { route_id: string };
  /** Drawn on the map without following it. */
  route_shown: { route_id: string };
  route_started: {
    route_id: string;
    is_reversed: boolean;
    /** Whether they were at its start, part of the way along it, or somewhere else on the trails. */
    from: 'start' | 'here' | 'elsewhere';
  };
  /** They went another way than the route that they were following. */
  route_left: { route_id: string };
  way_back_shown: {
    destination: string;
    is_gentle: boolean;
    was_chosen: boolean;
    /** Whether it had to point them to the nearest trail first. */
    is_off_trails: boolean;
  };
  way_back_refused: { reason: 'off-trails' };
  following_stopped: { kind: 'route' | 'back'; percent_done: number };
  /** They dragged along a chart to see where on the map it is. Once for each time it is shown. */
  elevation_explored: { chart: 'route' | 'following' | 'trail' | 'recording' };
  bounds_disabled: undefined;

  recording_started: undefined;
  recording_start_failed: { reason: 'outside-map' | 'permission-denied' | 'tracking-failed' };
  recording_paused: { reason: PauseReason };
  recording_resumed: undefined;
  recording_resume_failed: undefined;
  recording_recovered: { status: RecordingSession['status']; minutes_since_activity: number };
  /** Someone drove away with the recording still on. */
  drive_noticed: undefined;
  /** The question before the system's own. It is only asked once. */
  reminders_declined: undefined;
  reminders_answered: { is_granted: boolean };
  reminder_opened: { reason: HikeEnd['reason'] | 'off-route' };
  /** They kept recording after being told that the hike had ended. */
  hike_end_dismissed: { reason: HikeEnd['reason'] };
  /** The end of a recording was left out when it was saved. */
  recording_trimmed: { reason: HikeEnd['reason'] | null; removed_s: number; removed_m: number };
  save_form_opened: undefined;
  save_form_cancelled: undefined;
  recording_saved: RecordingProperties;
  recording_discarded: RecordingProperties;
  recording_uploaded: { duration_ms: number; size_kb: number };
  recording_upload_failed: {
    duration_ms: number;
    /** Null if there was no response. */
    status: number | null;
    is_timeout: boolean;
    /** The route is still on the phone. */
    will_retry: boolean;
  };

  history_opened: { recording_count: number };
  recording_opened: RouteProperties;
  recording_deleted: undefined;
  overlay_shown: undefined;
  legacy_recordings_imported: { imported_count: number; failed_count: number };
};

/**
 * `hike-ended` is agreeing that the hike is over. `stale` is a recording left behind by a closed app.
 * `tracking-failed` is GPS not restarting.
 */
export type PauseReason = 'user' | 'hike-ended' | 'stale' | 'tracking-failed';

type TrackArguments = {
  [E in keyof TelemetryEvents]: TelemetryEvents[E] extends undefined
    ? [event: E]
    : [event: E, properties: TelemetryEvents[E]];
}[keyof TelemetryEvents];

export type Track = (...args: TrackArguments) => void;

function getEnvironment(): string {
  if (__DEV__) return 'development';
  return Updates.channel || 'production';
}

function createPostHog(): PostHog | null {
  // Expo puts these into the bundle at build time, so they have to be written out in full.
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  if (!key) {
    if (__DEV__) {
      console.error(
        'EXPO_PUBLIC_POSTHOG_KEY variable required by PostHog is missing or un-configured, this ' +
          'causes events to be silently missed. This error stops appearing once ' +
          'EXPO_PUBLIC_POSTHOG_KEY is configured'
      );
    }
    return null;
  }

  const environment = getEnvironment();
  const commonProperties = {
    environment,
    update_id: Updates.updateId ?? 'embedded',
    runtime_version: Updates.runtimeVersion ?? null,
  };
  const client = new PostHog(key, {
    host: process.env.EXPO_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
    errorTracking: {
      autocapture: {
        uncaughtExceptions: true,
        // The JavaScript engine has room for one listener, and Sentry needs it. See `beforeSend`.
        unhandledRejections: false,
        console: ['error'],
        nativeCrashes: true,
        androidNdkCrashes: true,
      },
    },
    // `register` would miss the first event, which PostHog sends while it starts.
    before_send: (event) => ({
      ...event,
      properties: { ...commonProperties, ...event.properties },
    }),
    // There are no accounts, so without this PostHog would keep no history for each user.
    personProfiles: 'always',
    enableSessionReplay: true,
    sessionReplayConfig: {
      // Despite its name, this hides all text. Text inputs are hidden with PostHogMaskView instead.
      maskAllTextInputs: false,
      maskAllImages: false,
    },
    logs: {
      serviceName: SERVICE_NAME,
      serviceVersion: Application.nativeApplicationVersion ?? undefined,
      environment,
    },
    // There are no push notifications.
    capturePushNotificationSubscriptions: false,
    capturePushNotificationOpened: false,
  });

  // Native crashes never reach JavaScript, so they can only get this from the user.
  client.setPersonProperties({ environment });
  return client;
}

Sentry.init({
  dsn: 'https://b8aeee3910554706876c9c506e83b871@o513818.ingest.sentry.io/5616317',
  beforeSend(event, hint) {
    const isUnhandledRejection = event.exception?.values?.some(
      ({ mechanism }) => mechanism?.type === 'onunhandledrejection'
    );
    if (isUnhandledRejection) {
      posthog?.captureException(hint.originalException, { is_unhandled_rejection: true });
    }
    return event;
  },
});

Amplitude.init('1d4737f626618248997180e48f0bfd02', undefined, { disableCookies: true });
Amplitude.track('App Started');

/** Null when there is no key. Outside App.tsx, use the functions below instead of this. */
export const posthog = createPostHog();

/** Sends an event, and leaves it as a trail to follow in any error reported after it. */
export const track: Track = (...[event, properties]) => {
  posthog?.capture(event, properties);
  posthog?.addExceptionStep(event, properties);
  Sentry.addBreadcrumb({ category: 'event', message: event, data: properties, level: 'info' });
};

export function trackScreen(name: string) {
  void posthog?.screen(name);
}

/** Remembers something about this user, who is only known by a random id. */
export function describeUser(properties: UserProperties) {
  posthog?.setPersonProperties(properties);
}

/** Reports an error that the app caught. Uncaught ones are reported without this. */
export function reportError(
  error: unknown,
  { service, operation, ...details }: { service: string; operation: string } & LogAttributes
) {
  posthog?.captureException(error, { service, operation, ...details });
  Sentry.captureException(error, { tags: { service, operation }, extra: details });
}

/** Records what the app is doing behind the scenes, for working out what led to a problem. */
export function log(level: 'info' | 'warn', message: string, attributes?: LogAttributes) {
  posthog?.logger[level](message, attributes);
}

if (Updates.isEmergencyLaunch) {
  reportError(new Error(Updates.emergencyLaunchReason ?? 'An update failed to launch'), {
    service: 'updates',
    operation: 'launch',
  });
}
