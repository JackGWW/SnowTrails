const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['web-editor/**', 'cloudflare-workers/**', 'data/**', '.claude/**', '.yarn/**'],
  },
]);
