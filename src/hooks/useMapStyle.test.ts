import { act, renderHook } from '@testing-library/react-native';
import { isMapSaved } from '../services/offlineMap';
import { useMapStyle } from './useMapStyle';

jest.mock('../services/offlineMap', () => ({ isMapSaved: jest.fn() }));

type Source = { url?: string; tiles?: string[] };
const getSources = (styleJSON: string) =>
  Object.values((JSON.parse(styleJSON) as { sources: Record<string, Source> }).sources);

async function setUp({ isSaved }: { isSaved: boolean }) {
  jest.mocked(isMapSaved).mockReturnValue(isSaved);
  const { result } = await renderHook(() => useMapStyle());
  return {
    isUsingSavedMap: () => getSources(result.current.styleJSON).every(({ url }) => url),
    /** Whether nothing has to be looked up, so that the trails are drawn whatever happens. */
    isSelfContained: () =>
      getSources(result.current.styleJSON).every(({ url, tiles }) => !url && tiles) &&
      !('url' in result.current.terrain),
    loadStyle: () => act(async () => result.current.handleStyleLoaded()),
    haveTrouble: () => act(async () => result.current.handleTrouble()),
  };
}

test('uses the saved map only if there is one', async () => {
  expect((await setUp({ isSaved: true })).isUsingSavedMap()).toBe(true);
  expect((await setUp({ isSaved: false })).isSelfContained()).toBe(true);
});

test('does without the saved map if it cannot be loaded', async () => {
  const map = await setUp({ isSaved: true });
  await map.haveTrouble();
  expect(map.isSelfContained()).toBe(true);
});

test('keeps the saved map if only something around it is missing', async () => {
  const map = await setUp({ isSaved: true });
  await map.loadStyle();
  await map.haveTrouble();
  expect(map.isUsingSavedMap()).toBe(true);
});
