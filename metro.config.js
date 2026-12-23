const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const { unstableBeforeAssetSerializationDebugIdPlugin } = require('posthog-react-native/metro');

// Sentry and PostHog each label the bundle with an id of their own, to find its source map by.
module.exports = getSentryExpoConfig(__dirname, {
  unstable_beforeAssetSerializationPlugins: [unstableBeforeAssetSerializationDebugIdPlugin],
});
