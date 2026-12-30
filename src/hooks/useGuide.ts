import { useSyncExternalStore } from 'react';
import { guide } from '../services/guide';
import type { GuideState } from '../services/RouteGuide';

/** Part of what the route guide knows. Control it through `guide` in services/guide. */
export function useGuide<T>(select: (state: GuideState) => T): T {
  return useSyncExternalStore(guide.subscribe, () => select(guide.getState()));
}
