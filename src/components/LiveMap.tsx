import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  INITIAL_VIEW,
  useBackButton,
  useGuide,
  useGuideOnMap,
  useHikeEnd,
  useMapCamera,
  useMapOpening,
  useMapStyle,
  usePendingUploads,
  useRecording,
  useRecordingHistory,
  useUserLocation,
} from '../hooks';
import { guide, handleMapPosition } from '../services/guide';
import { recorder } from '../services/recording';
import { getChosenWalk, getRouteStart } from '../services/RouteGuide';
import { track } from '../services/telemetry';
import { colors, SCREEN_MARGIN, TOP_MARGIN } from '../theme';
import type { LatLng, Recording } from '../types';
import { MAP_CONFIG, MAPBOX_ACCESS_TOKEN } from '../utils/mapConfig';
import { getTrailCoordinates, type Trail } from '../utils/trails';
import { getReversedName } from '../utils/walkText';
import {
  BenchMarker,
  ExploredSpot,
  FollowedLineLayer,
  GuideLineLayer,
  HistoryRouteLayer,
  LiveRouteLayer,
  MapControlButtons,
  MapKey,
  OverlayPill,
  OverlayRouteLayer,
  showToast,
  StatusBarFade,
  SteepChevrons,
  TrailCard,
  TrailsLayer,
  TURN_BANNER_SPACE,
  TurnBanner,
  WayBackPanel,
  type ExploredSpotHandle,
} from './map';
import HistoryBottomSheet from './recordings/HistoryBottomSheet';
import RecordingPanel, { type RecordingPanelHandle } from './recordings/RecordingPanel';
import RouteSheet, { useRouteSheetHeight } from './routes/RouteSheet';
import StaticMap from './StaticMap';

void Mapbox.setAccessToken(MAPBOX_ACCESS_TOKEN);

const { northEast, southWest } = MAP_CONFIG.bounds;
const TRAIL_AREA = {
  ne: [northEast.longitude, northEast.latitude],
  sw: [southWest.longitude, southWest.latitude],
};
const WHOLE_WORLD = { ne: [180, 90], sw: [-180, -90] };

/** While recording, the trail card makes way for the recording panel again after this long. */
const CARD_WHILE_RECORDING_MS = 10000;

/** Behind the Record route button, or whichever panel has taken its place. */
const LOGO_POSITION = { left: SCREEN_MARGIN + 16, bottom: SCREEN_MARGIN + 17 };

/** Room for one pill above another. */
const PILL_SPACE = 52;

interface Props {
  /** Whether nothing covers the map any more. */
  isUncovered: boolean;
  /** Called once, when the map can be shown. */
  onReady: () => void;
  /** Goes back to the list that a route was opened from. */
  onBackToRoutes: () => void;
}

export default function LiveMap({ isUncovered, onReady, onBackToRoutes }: Props) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);
  const [overlay, setOverlay] = useState<Recording | null>(null);
  const [selectedTrail, setSelectedTrail] = useState<Trail | null>(null);
  const [panelHeight, setPanelHeight] = useState(0);
  const [isKeyOpen, setIsKeyOpen] = useState(false);
  const [isPaperMapOpen, setIsPaperMapOpen] = useState(false);
  const recordingPanelRef = useRef<RecordingPanelHandle>(null);
  const controlsHeight = useRef(0);
  const exploredSpotRef = useRef<ExploredSpotHandle>(null);
  const isLookingAhead = useRef(false);

  const user = useUserLocation();
  const camera = useMapCamera(cameraRef);
  const mapStyle = useMapStyle();
  const mapOpening = useMapOpening({
    user,
    camera,
    isUncovered,
    onOpen() {
      mapStyle.handleOpen();
      onReady();
    },
  });
  usePendingUploads(isUncovered);
  const history = useRecordingHistory();
  const isRecordingActive = useRecording().session !== null;
  const guided = useGuideOnMap({
    camera,
    sheetHeight: useRouteSheetHeight(),
    getControlsHeight: () => controlsHeight.current,
    closeOthers() {
      setSelectedTrail(null);
      setIsPaperMapOpen(false);
      history.close();
    },
    startRecording: async () => (await recordingPanelRef.current?.start()) ?? false,
    onBackToList: onBackToRoutes,
  });
  const position = useGuide((state) => (state.viewed ? state.position : null));
  useBackButton(guided.viewed !== null, guided.closeViewed);

  useEffect(() => {
    void recorder.reconnect().then((isRestored) => {
      if (!isRestored) {
        showToast('error', 'Could not check for an unfinished recording', 'Reopen the app to try again');
        return;
      }
      const { session, wasRecovered } = recorder.getState();
      if (!wasRecovered || !session) return;
      showToast(
        'info',
        'Recording recovered',
        session.status === 'recording' ? 'Still recording your route' : 'Resume or finish it below'
      );
    });
  }, []);

  useEffect(() => {
    if (!selectedTrail || !isRecordingActive) return;
    const timer = setTimeout(() => setSelectedTrail(null), CARD_WHILE_RECORDING_MS);
    return () => clearTimeout(timer);
  }, [selectedTrail, isRecordingActive]);

  // They may be far away by now, and it is the hike that they are asked to save.
  const hikeEndedAt = useHikeEnd()?.time ?? null;
  const wasFollowing = useRef(false);
  const showHike = useEffectEvent((endedAt: number) => {
    if (history.viewMode !== 'hidden' || guided.viewed) return;
    wasFollowing.current ||= camera.isFollowing;
    camera.showRoute(recorder.getRouteUntil(endedAt)?.coordinates ?? []);
  });
  const followAgain = useEffectEvent(() => {
    const isRecording = recorder.getState().session?.status === 'recording';
    if (wasFollowing.current && isRecording && history.viewMode === 'hidden') {
      camera.followWithCompass();
    }
    wasFollowing.current = false;
  });
  useEffect(() => {
    if (!isUncovered) return;
    if (hikeEndedAt !== null) showHike(hikeEndedAt);
    // They hiked on after all.
    else followAgain();
  }, [isUncovered, hikeEndedAt]);

  const handleUserLocation = (location: Mapbox.Location) => {
    handleMapPosition(location.coords);
    if (!user.handleUpdate(location)) camera.stopFollowing();
  };

  const handleCycleLocation = () => {
    if (!camera.isFollowing && !user.isInBounds) {
      track('location_follow_refused');
      showToast(
        'info',
        'Outside map area',
        'Location tracking is only available within the trail area'
      );
      return;
    }
    camera.cycleMode(user.getPosition());
  };

  const handleDisableBounds = () => {
    if (user.boundsDisabled) return;
    user.disableBounds();
    track('bounds_disabled');
    showToast('success', 'Bounds disabled', 'Map area checks are now off for testing');
  };

  const handleSelectTrail = (trail: Trail) => {
    // The history sheet is where the trail's card would go.
    if (history.viewMode !== 'hidden' || guided.viewed || guided.wayBack) return;
    setSelectedTrail(trail);
    track('trail_viewed', { trail_id: trail.id, trail_name: trail.trailName });
    // Someone following their own position is on or near the trail, and would lose their place.
    if (!camera.isFollowing) camera.showRoute(getTrailCoordinates(trail.id));
  };

  const openHistory = () => {
    setSelectedTrail(null);
    camera.saveView();
    track('history_opened', { recording_count: history.recordings.length });
    history.showList();
  };

  const closeHistory = () => {
    history.close();
    camera.restoreView();
  };

  const handleSelectRecording = async (id: string) => {
    const recording = await history.select(id);
    if (recording) camera.showRoute(recording.coordinates);
  };

  const handleSaved = () => {
    void history.reload();
    openHistory();
  };

  const { viewed, shown, line, wayBack } = guided;

  const showSpot = (spot: LatLng | null) => exploredSpotRef.current?.show(spot);

  /** The map is close to them while they hike, so it shows the whole way for as long as they drag. */
  const lookAhead = (spot: LatLng | null) => {
    showSpot(spot);
    if (!line || (spot !== null) === isLookingAhead.current) return;
    isLookingAhead.current = spot !== null;
    if (spot) {
      camera.saveView();
      camera.showRoute(line.walk.points, { panelHeight });
    } else camera.restoreView();
  };

  const isShowingDetails =
    selectedTrail !== null || history.isViewingRoute || viewed !== null || wayBack !== null;
  /** The line of a suggested route or the way back. */
  const drawn = viewed ?? (line ? null : shown);
  const isDimmed = history.isViewingRoute || drawn !== null || line !== null;
  const topOffset = insets.top + TOP_MARGIN;
  const pillOffset = topOffset + (line ? TURN_BANNER_SPACE : 0);

  return (
    <View style={styles.container}>
      <Mapbox.MapView
        style={styles.map}
        styleJSON={mapStyle.styleJSON}
        ph-no-capture // Moving the map would count as a tap. Tapping a trail has its own event.
        onDidFinishLoadingMap={mapOpening.handleMapLoaded}
        onDidFinishLoadingStyle={mapStyle.handleStyleLoaded}
        onMapLoadingError={mapOpening.handleMapLoadingError}
        onPress={() => setSelectedTrail(null)}
        onTouchStart={camera.handleTouch}
        onCameraChanged={camera.handleCameraChanged}
        compassEnabled={false}
        scaleBarEnabled={false}
        attributionEnabled={false}
        logoPosition={LOGO_POSITION}
      >
        <Mapbox.RasterDemSource
          key={mapStyle.key}
          id="mapbox-dem"
          {...mapStyle.terrain}
          tileSize={514}
          maxZoomLevel={14}
        >
          <Mapbox.Terrain
            sourceID="mapbox-dem"
            style={{ exaggeration: MAP_CONFIG.terrainExaggeration }}
          />
        </Mapbox.RasterDemSource>

        <Mapbox.Camera
          ref={cameraRef}
          defaultSettings={INITIAL_VIEW}
          minZoomLevel={MAP_CONFIG.minZoom}
          maxZoomLevel={MAP_CONFIG.maxZoom}
          maxBounds={user.boundsDisabled ? WHOLE_WORLD : TRAIL_AREA}
          followUserLocation={camera.isFollowing}
          followUserMode={
            camera.mode === 'compass'
              ? Mapbox.UserTrackingMode.FollowWithHeading
              : Mapbox.UserTrackingMode.Follow
          }
          followZoomLevel={MAP_CONFIG.followZoom}
          followPitch={camera.is3D ? MAP_CONFIG.pitch3D : 0}
        />

        {user.isPermitted && (
          <>
            <Mapbox.LocationPuck
              pulsing={{ isEnabled: true }}
              puckBearingEnabled
              puckBearing="heading"
            />
            <Mapbox.UserLocation visible={false} onUpdate={handleUserLocation} />
          </>
        )}

        <TrailsLayer
          selectedId={selectedTrail?.id ?? null}
          isDimmed={isDimmed}
          onSelect={handleSelectTrail}
        />
        <SteepChevrons
          selectedId={selectedTrail?.id ?? null}
          isDimmed={isDimmed}
        />
        <BenchMarker />

        {!history.isViewingRoute &&
          (drawn ? (
            <GuideLineLayer walk={getChosenWalk(drawn)} />
          ) : (
            line && <FollowedLineLayer line={line} />
          ))}

        {overlay && <OverlayRouteLayer coordinates={overlay.coordinates} />}
        {history.selected ? (
          <HistoryRouteLayer coordinates={history.selected.coordinates} />
        ) : (
          <LiveRouteLayer />
        )}
        {/* Starts again without a spot for every other chart. */}
        <ExploredSpot
          key={[
            viewed?.route.id,
            viewed?.isReversed,
            selectedTrail?.id,
            history.selected?.id,
            line?.kind,
          ].join()}
          ref={exploredSpotRef}
        />
      </Mapbox.MapView>

      <StatusBarFade />

      {overlay && !isShowingDetails && (
        <OverlayPill
          key={overlay.id}
          name={overlay.name}
          phLabel="Overlay name"
          hint="Shows this route on the map"
          clearLabel="Remove past route"
          isDashed
          onPress={() => camera.showRoute(overlay.coordinates, { panelHeight })}
          onClear={() => setOverlay(null)}
          topOffset={pillOffset + (shown && !line ? PILL_SPACE : 0)}
        />
      )}
      {shown && !line && !isShowingDetails && (
        <OverlayPill
          key={shown.route.id}
          name={shown.isReversed ? getReversedName(shown.route.name) : shown.route.name}
          phLabel="Shown route"
          hint="Shows the details of this route"
          clearLabel="Take route off the map"
          onPress={guided.openShown}
          onClear={() => guide.clearShown()}
          topOffset={pillOffset}
        />
      )}
      {line && !viewed && !history.isViewingRoute && (
        <TurnBanner line={line} onStop={guided.stopFollowing} topOffset={topOffset} />
      )}

      {!history.isViewingRoute && !viewed && (
        <MapControlButtons
          is3DMode={camera.is3D}
          locationMode={camera.mode}
          isGoingBack={line?.kind === 'back'}
          onWayBack={guided.toggleWayBack}
          onToggle3D={camera.toggle3D}
          onCycleLocation={handleCycleLocation}
          onOpenHistory={isRecordingActive ? openHistory : undefined}
          onOpenKey={() => setIsKeyOpen(true)}
          bottomOffset={panelHeight}
        />
      )}

      <RecordingPanel
        ref={recordingPanelRef}
        canStart={user.isInBounds}
        isHidden={isShowingDetails}
        onHeightChange={(height) => {
          controlsHeight.current = height;
          setPanelHeight(height);
        }}
        onOpenHistory={openHistory}
        onHiking={camera.followWithCompass}
        onSaved={handleSaved}
        onExplore={lookAhead}
      />

      {selectedTrail && (
        <TrailCard
          trail={selectedTrail}
          onClose={() => setSelectedTrail(null)}
          onHeightChange={setPanelHeight}
          onExplore={showSpot}
        />
      )}

      {wayBack && !history.isViewingRoute && (
        <WayBackPanel
          line={wayBack}
          onPick={guided.showWayBack}
          onClose={guided.closeWayBack}
          onHeightChange={setPanelHeight}
        />
      )}
      {viewed && (
        <RouteSheet
          key={viewed.route.id}
          choice={viewed}
          start={getRouteStart(viewed, position)}
          onBack={guided.closeViewed}
          onReverse={guided.reverseViewed}
          onStart={() => void guided.startViewed()}
          onShow={guided.showViewed}
          onExplore={showSpot}
        />
      )}

      <HistoryBottomSheet
        viewMode={history.viewMode}
        recordings={history.recordings}
        isImporting={history.isImporting}
        selectedRecording={history.selected}
        onClose={closeHistory}
        onSelectRecording={handleSelectRecording}
        onBackToList={history.showList}
        onDelete={history.remove}
        onAddAsOverlay={(recording) => {
          setOverlay(recording);
          track('overlay_shown');
          closeHistory();
        }}
        onDetailHeightChange={setPanelHeight}
        onExplore={showSpot}
      />

      <MapKey
        isOpen={isKeyOpen}
        onClose={() => setIsKeyOpen(false)}
        onOpenPaperMap={() => {
          setIsKeyOpen(false);
          setIsPaperMapOpen(true);
          track('paper_map_opened');
        }}
        onTripleTap={handleDisableBounds}
      />
      {isPaperMapOpen && <StaticMap onClose={() => setIsPaperMapOpen(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.frost,
  },
  map: {
    flex: 1,
  },
});
