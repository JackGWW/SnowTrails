import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { track } from '../services/telemetry';
import { getTrailCoordinates, type Trail } from '../utils/trails';
import type { useMapCamera } from './useMapCamera';

/** During a recording the card makes way for the recording's figures by itself. */
const CARD_WHILE_RECORDING_MS = 10000;

interface Options {
  camera: Pick<
    ReturnType<typeof useMapCamera>,
    'isFollowing' | 'showRoute' | 'leaveUser' | 'restoreView'
  >;
  isRecording: boolean;
}

/** The trail that was tapped, and what its card does to the map. */
export function useTrailCard({ camera, isRecording }: Options) {
  const [trail, setTrail] = useState<Trail | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hasLeftUser = useRef(false);

  const close = () => {
    setTrail(null);
    if (!hasLeftUser.current) return;
    hasLeftUser.current = false;
    camera.restoreView();
  };

  const keepOpen = () => {
    clearTimeout(closeTimer.current);
    if (isRecording) closeTimer.current = setTimeout(close, CARD_WHILE_RECORDING_MS);
  };
  const handleOpened = useEffectEvent(keepOpen);
  useEffect(() => {
    if (!trail) return;
    handleOpened();
    return () => clearTimeout(closeTimer.current);
  }, [trail, isRecording]);

  return {
    trail,
    close,

    open(selected: Trail) {
      setTrail(selected);
      track('trail_viewed', { trail_id: selected.id, trail_name: selected.trailName });
      // Someone following their own position is on or near the trail, and would lose their place.
      if (!camera.isFollowing) camera.showRoute(getTrailCoordinates(selected.id));
    },

    /** Call this while they drag along the chart. All of the trail has to be on the map for that. */
    handleExplore(panelHeight: number) {
      if (!trail) return;
      keepOpen();
      if (camera.leaveUser(getTrailCoordinates(trail.id), { panelHeight })) {
        hasLeftUser.current = true;
      }
    },
  };
}
