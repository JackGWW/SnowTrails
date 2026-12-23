const withPostHog = require('posthog-react-native/expo');

/**
 * Uploads source maps and native symbols to PostHog during native builds, so that its stack traces
 * are readable. PostHog's plugin fails the build when it can't log in, so it is left out of builds
 * that have no key.
 */
module.exports = function withPostHogUpload(config) {
  if (!process.env.HOG_PERSONAL_API_KEY) return config;
  // Building the same commit twice uploads the same files.
  return withPostHog(config, { uploadNativeSymbols: true, skipOnConflict: true });
};
