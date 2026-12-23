import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import {
  useMapCamera,
  useRecording,
  useRecordingHistory,
  useUserLocation,
} from '../hooks';
import { recorder } from '../services/recording';
import { track } from '../services/telemetry';
import { colors, SCREEN_MARGIN } from '../theme';
import type { Recording } from '../types';
import { MAP_CONFIG, MAPBOX_ACCESS_TOKEN } from '../utils/mapConfig';
import { getTrailCoordinates, type Trail } from '../utils/trails';
import {
  BenchMarker,
  HistoryRouteLayer,
  LiveRouteLayer,
  LoadingOverlay,
  MapControlButtons,
  MapKey,
  OverlayPill,
  OverlayRouteLayer,
  showToast,
  StatusBarFade,
  SteepChevrons,
  toastConfig,
  TrailCard,
  TrailsLayer,
} from './map';
import winterStyle from './map/winterStyle.json';
import HistoryBottomSheet from './recordings/HistoryBottomSheet';
import RecordingPanel from './recordings/RecordingPanel';

void Mapbox.setAccessToken(MAPBOX_ACCESS_TOKEN);

const { northEast, southWest } = MAP_CONFIG.bounds;
const TRAIL_AREA = {
  ne: [northEast.longitude, northEast.latitude],
  sw: [southWest.longitude, southWest.latitude],
};
const WHOLE_WORLD = { ne: [180, 90], sw: [-180, -90] };

/** While recording, the trail card makes way for the recording panel again after this long. */
const CARD_WHILE_RECORDING_MS = 10000;

const MAP_STYLE = JSON.stringify(winterStyle);

/** Between the status bar and what floats at the top of the map. */
const TOP_MARGIN = 12;

/** Behind the Record route button, or whichever panel has taken its place. */
const LOGO_POSITION = { left: SCREEN_MARGIN + 16, bottom: SCREEN_MARGIN + 17 };

export default function LiveMap() {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);
  const [isLoading, setIsLoading] = useState(true);
  const mapLoad = useRef({ startedAt: 0, hasFailed: false });
  const [overlay, setOverlay] = useState<Recording | null>(null);
  const [selectedTrail, setSelectedTrail] = useState<Trail | null>(null);
  const [panelHeight, setPanelHeight] = useState(0);
  const [isKeyOpen, setIsKeyOpen] = useState(false);

  const user = useUserLocation();
  const camera = useMapCamera(cameraRef);
  const history = useRecordingHistory();
  const isRecordingActive = useRecording().session !== null;

  useEffect(() => {
    mapLoad.current.startedAt = performance.now();
  }, []);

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

  const getMapLoadDuration = () => Math.round(performance.now() - mapLoad.current.startedAt);

  /** Mapbox calls this for every tile it can't get, so without a connection it runs many times. */
  const handleMapLoadingError = () => {
    if (mapLoad.current.hasFailed) return;
    mapLoad.current.hasFailed = true;
    track('map_load_failed', { duration_ms: getMapLoadDuration() });
  };

  const handleMapLoaded = async () => {
    setIsLoading(false);
    track('map_loaded', { duration_ms: getMapLoadDuration() });
    const located = await user.locate();
    camera.showInitialView(located?.isInBounds ? located.position : MAP_CONFIG.defaultCenter);
  };

  const handleUserLocation = (location: Mapbox.Location) => {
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
    if (history.viewMode !== 'hidden') return;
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

  const isShowingDetails = selectedTrail !== null || history.isViewingRoute;

  return (
    <View style={styles.container}>
      <Mapbox.MapView
        style={styles.map}
        styleJSON={MAP_STYLE}
        ph-no-capture // Moving the map would count as a tap. Tapping a trail has its own event.
        onDidFinishLoadingMap={handleMapLoaded}
        onMapLoadingError={handleMapLoadingError}
        onPress={() => setSelectedTrail(null)}
        onCameraChanged={camera.handleCameraChanged}
        compassEnabled={false}
        scaleBarEnabled={false}
        attributionEnabled={false}
        logoPosition={LOGO_POSITION}
      >
        <Mapbox.RasterDemSource
          id="mapbox-dem"
          url="mapbox://mapbox.terrain-rgb"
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

        <Mapbox.LocationPuck
          pulsing={{ isEnabled: true }}
          puckBearingEnabled
          puckBearing="heading"
        />
        <Mapbox.UserLocation visible={false} onUpdate={handleUserLocation} />

        <TrailsLayer
          selectedId={selectedTrail?.id ?? null}
          isDimmed={history.isViewingRoute}
          onSelect={handleSelectTrail}
        />
        <SteepChevrons
          selectedId={selectedTrail?.id ?? null}
          isDimmed={history.isViewingRoute}
        />
        <BenchMarker />

        {overlay && <OverlayRouteLayer coordinates={overlay.coordinates} />}
        {history.selected ? (
          <HistoryRouteLayer coordinates={history.selected.coordinates} />
        ) : (
          <LiveRouteLayer />
        )}
      </Mapbox.MapView>

      <StatusBarFade />

      {overlay && !isShowingDetails && (
        <OverlayPill
          key={overlay.id}
          name={overlay.name}
          onPress={() => camera.showRoute(overlay.coordinates, { panelHeight })}
          onClear={() => setOverlay(null)}
          topOffset={insets.top + TOP_MARGIN}
        />
      )}

      {!history.isViewingRoute && (
        <MapControlButtons
          is3DMode={camera.is3D}
          locationMode={camera.mode}
          onToggle3D={camera.toggle3D}
          onCycleLocation={handleCycleLocation}
          onOpenHistory={isRecordingActive ? openHistory : undefined}
          onOpenKey={() => setIsKeyOpen(true)}
          bottomOffset={panelHeight}
        />
      )}

      <RecordingPanel
        canStart={user.isInBounds}
        isHidden={isShowingDetails}
        onHeightChange={setPanelHeight}
        onOpenHistory={openHistory}
        onStarted={camera.followWithCompass}
        onSaved={handleSaved}
      />

      {selectedTrail && (
        <TrailCard
          trail={selectedTrail}
          onClose={() => setSelectedTrail(null)}
          onHeightChange={setPanelHeight}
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
      />

      <MapKey
        isOpen={isKeyOpen}
        onClose={() => setIsKeyOpen(false)}
        onTripleTap={handleDisableBounds}
      />

      {isLoading && <LoadingOverlay />}
      <Toast config={toastConfig} topOffset={insets.top + TOP_MARGIN} />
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
