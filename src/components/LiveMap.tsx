import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import {
  useMapCamera,
  useRecording,
  useRecordingHistory,
  useStatsBarAnimation,
  useUserLocation,
} from '../hooks';
import { recorder } from '../services/recording';
import type { Recording } from '../types';
import { MAP_CONFIG, MAPBOX_ACCESS_TOKEN } from '../utils/mapConfig';
import {
  HistoryRouteLayer,
  Legend,
  LiveRouteLayer,
  LoadingOverlay,
  MapControlButtons,
  OverlayPill,
  OverlayRouteLayer,
  showToast,
  toastConfig,
  TrailsLayer,
  type TrailsLayerHandle,
} from './map';
import AllTrailMarkers from './markers/AllTrailMarkers';
import HistoryBottomSheet from './recordings/HistoryBottomSheet';
import RecordingPanel from './recordings/RecordingPanel';

void Mapbox.setAccessToken(MAPBOX_ACCESS_TOKEN);

const { northEast, southWest } = MAP_CONFIG.bounds;
const TRAIL_AREA = {
  ne: [northEast.longitude, northEast.latitude],
  sw: [southWest.longitude, southWest.latitude],
};
const WHOLE_WORLD = { ne: [180, 90], sw: [-180, -90] };

const OVERLAY_TOP = 12;

export default function LiveMap() {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);
  const trailsRef = useRef<TrailsLayerHandle>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [overlay, setOverlay] = useState<Recording | null>(null);

  const user = useUserLocation();
  const camera = useMapCamera(cameraRef);
  const history = useRecordingHistory();
  const isRecordingActive = useRecording().session !== null;
  const statsBar = useStatsBarAnimation(isRecordingActive);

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
        session.status === 'recording' ? 'Still recording your route' : 'Resume or save it below'
      );
    });
  }, []);

  const handleMapLoaded = async () => {
    setIsLoading(false);
    const located = await user.locate();
    camera.showInitialView(located?.isInBounds ? located.position : MAP_CONFIG.defaultCenter);
  };

  const handleUserLocation = (location: Mapbox.Location) => {
    if (!user.handleUpdate(location)) camera.stopFollowing();
  };

  const handleCycleLocation = () => {
    if (!camera.isFollowing && !user.isInBounds) {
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
    showToast('success', 'Bounds disabled', 'Map area checks are now off for testing');
  };

  const openHistory = () => {
    camera.saveView();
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

  return (
    <View style={styles.container}>
      <Mapbox.MapView
        style={styles.map}
        styleURL={MAP_CONFIG.styleURL}
        onDidFinishLoadingMap={handleMapLoaded}
        onPress={() => trailsRef.current?.clearSelection()}
        onCameraChanged={camera.handleCameraChanged}
        compassEnabled={false}
        scaleBarEnabled={false}
        attributionEnabled={false}
        logoEnabled={false}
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

        <TrailsLayer ref={trailsRef} />
        <AllTrailMarkers />

        {overlay && <OverlayRouteLayer coordinates={overlay.coordinates} />}
        {history.selected ? (
          <HistoryRouteLayer coordinates={history.selected.coordinates} />
        ) : (
          <LiveRouteLayer />
        )}
      </Mapbox.MapView>

      <Legend onTripleTap={handleDisableBounds} topOffset={OVERLAY_TOP + insets.top} />

      {overlay && (
        <OverlayPill
          key={overlay.id}
          name={overlay.name}
          onPress={() => camera.showRoute(overlay.coordinates)}
          onClear={() => setOverlay(null)}
          topOffset={OVERLAY_TOP + insets.top}
        />
      )}

      {!history.isViewingRoute && (
        <MapControlButtons
          is3DMode={camera.is3D}
          locationMode={camera.mode}
          onToggle3D={camera.toggle3D}
          onCycleLocation={handleCycleLocation}
          onOpenHistory={openHistory}
          translateY={statsBar.buttonsTranslateY}
        />
      )}

      <RecordingPanel
        canStart={user.isInBounds}
        controlsHidden={history.isViewingRoute}
        barTranslateY={statsBar.barTranslateY}
        buttonsTranslateY={statsBar.buttonsTranslateY}
        onBarLayout={statsBar.handleBarLayout}
        onStarted={camera.followWithCompass}
        onSaved={handleSaved}
      />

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
          closeHistory();
        }}
      />

      {isLoading && <LoadingOverlay />}
      <Toast config={toastConfig} bottomOffset={22} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F7F7',
  },
  map: {
    flex: 1,
  },
});
