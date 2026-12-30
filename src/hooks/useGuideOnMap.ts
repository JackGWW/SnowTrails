import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { showToast } from '../components/map/ToastConfig';
import { guide } from '../services/guide';
import { getChosenWalk, type Destination, type RouteChoice } from '../services/RouteGuide';
import { track } from '../services/telemetry';
import { useGuide } from './useGuide';
import type { useMapCamera } from './useMapCamera';

/** At its highest, when there is a gentler way as well. */
const WAY_BACK_PANEL_HEIGHT = 220;
/** What it says about getting to the trails first. */
const OFF_TRAILS_HEIGHT = 56;

interface Options {
  camera: ReturnType<typeof useMapCamera>;
  /** The panel that a route's details are in. */
  sheetHeight: number;
  /** What is along the bottom of the map while no details are open. */
  getControlsHeight: () => number;
  /** Closes anything else that is open on the map. */
  closeOthers: () => void;
  /** Starts recording if nothing is being recorded. Returns whether it is on now. */
  startRecording: () => Promise<boolean>;
  onBackToList: () => void;
}

/** Routes and the way back, as far as the map has to do with them. `guide` knows the rest. */
export function useGuideOnMap({
  camera,
  sheetHeight,
  getControlsHeight,
  closeOthers,
  startRecording,
  onBackToList,
}: Options) {
  const viewed = useGuide((state) => state.viewed);
  const shown = useGuide((state) => state.shown);
  const line = useGuide((state) => state.line);
  const [isWayBackOpen, setIsWayBackOpen] = useState(false);
  /** Whether the details were opened from the map, so that closing them stays there. */
  const isFromMap = useRef(false);

  const showOnMap = (choice: RouteChoice) =>
    camera.showRoute(getChosenWalk(choice).points, { panelHeight: getControlsHeight() });

  const handleViewed = useEffectEvent(() => {
    if (!viewed) return;
    closeOthers();
    camera.saveView();
    camera.showRoute(getChosenWalk(viewed).points, { panelHeight: sheetHeight });
  });
  const viewedId = viewed?.route.id;
  useEffect(() => {
    if (viewedId) handleViewed();
  }, [viewedId]);

  const showWayBack = (to?: Destination, isGentle?: boolean) => {
    const result = guide.goBack({ to, isGentle });
    if (result === 'off-trails') {
      showToast('info', 'You’re far from the trails', 'Way back works within 1km of them');
      return;
    }
    if (result === 'there') {
      showToast('info', 'You’re already there');
      return;
    }
    closeOthers();
    setIsWayBackOpen(true);
    const { line: added, position } = guide.getState();
    if (added && position) {
      camera.showRoute([position, ...added.walk.points], {
        panelHeight: WAY_BACK_PANEL_HEIGHT + (added.isAway ? OFF_TRAILS_HEIGHT : 0),
      });
    }
  };

  return {
    viewed,
    shown,
    line,
    wayBack: isWayBackOpen && line?.kind === 'back' && !viewed ? line : null,

    closeViewed() {
      setIsWayBackOpen(false);
      guide.closeView();
      camera.restoreView();
      if (!isFromMap.current) onBackToList();
      isFromMap.current = false;
    },

    reverseViewed() {
      if (!viewed) return;
      guide.view({ ...viewed, isReversed: !viewed.isReversed });
      track('route_reversed', { route_id: viewed.route.id });
    },

    /** Keeps the route on the map, for looking around or getting to its start. */
    showViewed() {
      if (!viewed) return;
      isFromMap.current = false;
      setIsWayBackOpen(false);
      guide.show(viewed);
      showOnMap(viewed);
      track('route_shown', { route_id: viewed.route.id });
    },

    async startViewed() {
      if (!viewed || !(await startRecording())) return;
      isFromMap.current = false;
      setIsWayBackOpen(false);
      guide.startRoute(viewed);
      camera.followWithCompass();
    },

    openShown() {
      if (!shown) return;
      isFromMap.current = true;
      guide.view(shown);
      track('route_viewed', { route_id: shown.route.id, from: 'map' });
    },

    toggleWayBack() {
      if (isWayBackOpen && line?.kind === 'back') {
        setIsWayBackOpen(false);
        camera.followWithCompass();
      } else if (line?.kind === 'back') {
        showWayBack(line.to, line.isGentle);
      } else {
        showWayBack();
      }
    },
    showWayBack,

    /** The line and the directions stay. */
    closeWayBack() {
      setIsWayBackOpen(false);
      camera.followWithCompass();
    },

    stopFollowing() {
      setIsWayBackOpen(false);
      guide.stopFollowing();
    },
  };
}
