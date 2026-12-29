// The app's own tracking code. Node runs TypeScript directly, but needs help with imports that have
// no file extension.
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier.startsWith('.') && !extname(specifier) ? `${specifier}.ts` : specifier, context),
});

export const { TrackProcessor, measureRoute } = await import('../../src/services/TrackProcessor.ts');
export const { createTerrainLookup, DELTA_ZERO } = await import('../../src/services/TerrainModel.ts');
export const { HikeWatch, STILL_MS } = await import('../../src/services/HikeWatch.ts');
