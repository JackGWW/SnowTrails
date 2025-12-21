import React, { useState, useEffect, useRef, useCallback } from "react";
import { StyleSheet, View, Animated, Alert, Linking } from "react-native";
import Mapbox from "@rnmapbox/maps";
import Spinner from "react-native-loading-spinner-overlay";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import Toast from 'react-native-toast-message';

// Trail components
import AllTrailMarkers from "./markers/AllTrailMarkers";

// Map UI components
import {
  RecordingStatsBar,
  RecordingControls,
  MapControlButtons,
  OverlayPill,
  Legend,
  TrailsLayer,
  OverlayRouteLayer,
  CurrentRouteLayer,
  HistoryDetailRouteLayer,
  toastConfig,
} from './map';

// Recording components
import SaveRecordingModal from './recordings/SaveRecordingModal';
import HistoryBottomSheet from './recordings/HistoryBottomSheet';

// Hooks
import { useRecording, useLocationMode, useHistorySheet, useOverlay } from '../hooks';

// Services
import { uploadRecording } from '../services/RecordingUploadService';
import { saveRecording, getAllRecordings, deleteRecording } from '../services/RecordingStorageService';

// Utils
import { MAP_CONFIG } from '../utils/mapConfig';
import { generateRecordingName } from '../utils/recordingNameGenerator';
import { RecordingState, HistoryViewMode, LocationMode } from '../utils/constants';
import { getBoundsFromCoordinates } from '../utils/formatters';

// Set Mapbox access token
Mapbox.setAccessToken("pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg");

const MAP_BOUNDS = MAP_CONFIG.bounds;

function LiveMap() {
  const insets = useSafeAreaInsets();

  // Map state
  const [spinner, setSpinner] = useState(true);
  const [currentLatitude, setCurrentLatitude] = useState(44.519);
  const [currentLongitude, setCurrentLongitude] = useState(-80.352);
  const [is3DMode, setIs3DMode] = useState(false);
  const [isUserInBounds, setIsUserInBounds] = useState(false);
  const [boundsOverrideEnabled, setBoundsOverrideEnabled] = useState(false);

  // Modal state
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveModalSeed, setSaveModalSeed] = useState(null);
  const [isSavingRecording, setIsSavingRecording] = useState(false);
  const [savedRecordings, setSavedRecordings] = useState([]);
  const [statsBarHeight, setStatsBarHeight] = useState(0);

  // Animations
  const statsAnimation = useRef(new Animated.Value(0)).current;

  // Refs
  const cameraRef = useRef(null);
  const trailsLayerRef = useRef(null);
  const legendTapCountRef = useRef(0);
  const legendTapTimeoutRef = useRef(null);
  const savedCameraStateRef = useRef(null);
  const currentCameraStateRef = useRef(null);

  // Custom hooks
  const locationModeHook = useLocationMode({ isUserInBounds });

  const recording = useRecording({
    onRecordingStart: () => locationModeHook.enableCompass(),
  });

  const historySheet = useHistorySheet();
  const overlay = useOverlay();

  // Check if coordinates are within map bounds
  const isWithinBounds = useCallback((lat, lon) => {
    if (boundsOverrideEnabled) return true;
    return (
      lat >= MAP_BOUNDS.southWest.latitude &&
      lat <= MAP_BOUNDS.northEast.latitude &&
      lon >= MAP_BOUNDS.southWest.longitude &&
      lon <= MAP_BOUNDS.northEast.longitude
    );
  }, [boundsOverrideEnabled]);

  // Animate stats panel based on recording state
  useEffect(() => {
    const isActive = recording.recordingState !== RecordingState.IDLE;
    Animated.spring(statsAnimation, {
      toValue: isActive ? 1 : 0,
      useNativeDriver: true,
      tension: 80,
      friction: 12,
    }).start();
  }, [recording.recordingState, statsAnimation]);

  // Cleanup legend tap timeout
  useEffect(() => {
    return () => {
      if (legendTapTimeoutRef.current) {
        clearTimeout(legendTapTimeoutRef.current);
      }
    };
  }, []);

  // Load recordings on mount
  useEffect(() => {
    loadRecordingsFromStorage();
  }, []);

  const loadRecordingsFromStorage = async () => {
    const result = await getAllRecordings();
    if (result.success) {
      setSavedRecordings(result.data);
    }
  };

  const enableLocationPermissions = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      console.log('Location permission was denied');
    }
  };

  const mapSetup = async () => {
    setSpinner(false);
    await enableLocationPermissions();

    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const userLat = location.coords.latitude;
      const userLon = location.coords.longitude;
      const withinBounds = isWithinBounds(userLat, userLon);

      setIsUserInBounds(withinBounds);
      setCurrentLatitude(userLat);
      setCurrentLongitude(userLon);

      if (cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: withinBounds ? [userLon, userLat] : [-80.351933, 44.519949],
          zoomLevel: 15,
          pitch: 0,
          heading: 210,
          animationDuration: 0,
        });
      }
    } catch (error) {
      console.log('Could not get user location:', error);
      if (cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: [-80.351933, 44.519949],
          zoomLevel: 15,
          pitch: 0,
          heading: 210,
          animationDuration: 0,
        });
      }
    }
  };

  const updateCurrentLocation = (location) => {
    if (location?.coords) {
      const lat = location.coords.latitude;
      const lon = location.coords.longitude;
      const inBounds = isWithinBounds(lat, lon);

      setCurrentLatitude(lat);
      setCurrentLongitude(lon);
      setIsUserInBounds(inBounds);

      if (!locationModeHook.isOff && !inBounds) {
        locationModeHook.disable();
      }
    }
  };

  // Clear trail selection when tapping elsewhere on the map
  const clearTrailSelection = () => {
    trailsLayerRef.current?.clearSelection();
  };

  // Location mode cycling
  const cycleLocationMode = () => {
    if (!cameraRef.current) return;

    const result = locationModeHook.cycle();
    if (!result.success) {
      Toast.show({
        type: 'info',
        text1: 'Outside map area',
        text2: 'Location tracking is only available within the trail area',
        position: 'bottom',
      });
      return;
    }

    // Center camera when enabling follow mode
    if (result.mode === LocationMode.FOLLOW) {
      cameraRef.current.setCamera({
        centerCoordinate: [currentLongitude, currentLatitude],
        animationDuration: 500,
      });
    }
  };

  const onCameraChanged = (state) => {
    // Track current camera position for restoration
    if (state.properties) {
      currentCameraStateRef.current = {
        center: state.properties.center,
        zoom: state.properties.zoom,
        pitch: state.properties.pitch,
        heading: state.properties.heading,
      };
    }
    
    if (!locationModeHook.isOff && state.gestures?.isGestureActive) {
      locationModeHook.disable();
    }
  };

  const toggle3DMode = () => {
    const newMode = !is3DMode;
    setIs3DMode(newMode);
    cameraRef.current?.setCamera({
      pitch: newMode ? 45 : 0,
      animationDuration: 500,
    });
  };

  const handleLegendPress = () => {
    legendTapCountRef.current += 1;

    if (legendTapTimeoutRef.current) {
      clearTimeout(legendTapTimeoutRef.current);
    }

    legendTapTimeoutRef.current = setTimeout(() => {
      legendTapCountRef.current = 0;
    }, 800);

    if (legendTapCountRef.current >= 3 && !boundsOverrideEnabled) {
      legendTapCountRef.current = 0;
      setBoundsOverrideEnabled(true);
      setIsUserInBounds(true);
      Toast.show({
        type: 'success',
        text1: 'Bounds disabled',
        text2: 'Map area checks are now off for testing',
        position: 'bottom',
      });
    }
  };

  const onMapPress = () => {
    // Clear any trail/marker selection when tapping on empty map area
    // Trail taps are handled by TrailsLayer's onPress, marker taps by AllTrailMarkers
    clearTrailSelection();
  };

  // Recording handlers
  const handleStartRecording = async () => {
    if (!isUserInBounds) {
      Toast.show({
        type: 'info',
        text1: 'Outside map area',
        text2: 'Recording is only available within the trail area',
        position: 'bottom',
      });
      return;
    }

    const result = await recording.start();
    if (!result.success) {
      if (result.reason === 'permission') {
        Alert.alert(
          'Location Permission Required',
          'Location access is required to record your snowshoe route.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
      } else {
        Toast.show({
          type: 'error',
          text1: 'Failed to start recording',
          text2: 'Could not start location tracking',
          position: 'bottom',
        });
      }
    }
  };

  const handlePauseRecording = () => recording.pause();

  const handleResumeRecording = async () => {
    const success = await recording.resume();
    if (!success) {
      Toast.show({
        type: 'error',
        text1: 'Failed to resume recording',
        position: 'bottom',
      });
    }
  };

  const handleOpenSaveModal = () => {
    setSaveModalSeed(Date.now());
    setShowSaveModal(true);
  };

  const handleCloseSaveModal = () => {
    setShowSaveModal(false);
    setSaveModalSeed(null);
  };

  const handleSaveRecording = async (name) => {
    if (isSavingRecording) return;
    setIsSavingRecording(true);

    const timestamp = saveModalSeed || Date.now();
    const trimmedName = name.trim() || generateRecordingName(timestamp);
    const recordingData = recording.getRecordingData(trimmedName, timestamp);

    const result = await saveRecording(recordingData);
    if (!result.success) {
      Toast.show({
        type: 'error',
        text1: 'Failed to save recording',
        position: 'bottom',
      });
      setIsSavingRecording(false);
      return;
    }

    // Upload if distance >= 100m
    if (recording.distance >= 100) {
      uploadRecording(recording.coordinates, {
        distance: recording.distance,
        elevationGain: recording.elevationGain,
        elapsedTime: recording.elapsedTime,
        timestamp,
      }).catch((error) => {
        console.error('[LiveMap] Upload promise rejected:', error);
      });
    }

    await recording.reset();
    await loadRecordingsFromStorage();

    handleCloseSaveModal();
    setIsSavingRecording(false);
    historySheet.open();
  };

  const handleDeleteRecording = () => {
    Alert.alert(
      'Delete Recording',
      'Delete this recording? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            // Upload if distance >= 100m before deletion
            if (recording.distance >= 100) {
              uploadRecording(recording.coordinates, {
                distance: recording.distance,
                elevationGain: recording.elevationGain,
                elapsedTime: recording.elapsedTime,
                timestamp: recording.getStartTime(),
              }).catch((err) => {
                console.error('[LiveMap] Upload promise rejected:', err);
              });
            }
            await recording.reset();
          },
        },
      ]
    );
  };

  const handleDeleteSavedRecording = async (recordingId) => {
    setSavedRecordings((prev) => prev.filter((item) => item.id !== recordingId));
    const result = await deleteRecording(recordingId);

    if (!result.success) {
      Toast.show({
        type: 'error',
        text1: 'Failed to delete recording',
        position: 'bottom',
      });
      loadRecordingsFromStorage();
    }
  };

  // Camera fitting
  const fitCameraToRecording = useCallback((rec) => {
    if (rec?.coordinates?.length > 0 && cameraRef.current) {
      const bounds = getBoundsFromCoordinates(rec.coordinates);
      if (bounds) {
        cameraRef.current.fitBounds(bounds.northEast, bounds.southWest, 80, 500);
      }
    }
  }, []);

  // History sheet handlers
  const handleOpenHistory = useCallback(() => {
    savedCameraStateRef.current = {
      locationMode: locationModeHook.locationMode,
      camera: currentCameraStateRef.current,
    };
    historySheet.open();
  }, [historySheet, locationModeHook.locationMode]);

  const handleSelectHistoryRecording = useCallback((rec) => {
    historySheet.selectRecording(rec);
    locationModeHook.disable();
    // Allow the location mode to disable before fitting the camera
    setTimeout(() => {
      fitCameraToRecording(rec);
    }, 50);
  }, [historySheet, locationModeHook, fitCameraToRecording]);

  const handleBackToHistoryList = useCallback(() => {
    historySheet.backToList();
  }, [historySheet]);

  const handleCloseHistory = useCallback(() => {
    historySheet.close();
    if (savedCameraStateRef.current) {
      const { locationMode, camera } = savedCameraStateRef.current;
      
      // Restore camera position if we were in OFF mode (follow/compass modes will take over anyway)
      if (locationMode === LocationMode.OFF && camera && cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: camera.center,
          zoomLevel: camera.zoom,
          pitch: camera.pitch,
          heading: camera.heading,
          animationDuration: 500,
        });
      }
      
      locationModeHook.setMode(locationMode);
      savedCameraStateRef.current = null;
    }
  }, [historySheet, locationModeHook]);

  const handleAddAsOverlay = useCallback((rec) => {
    overlay.setOverlay(rec);
    historySheet.close();
    if (savedCameraStateRef.current) {
      const { locationMode, camera } = savedCameraStateRef.current;
      
      // Restore camera position if we were in OFF mode (follow/compass modes will take over anyway)
      if (locationMode === LocationMode.OFF && camera && cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: camera.center,
          zoomLevel: camera.zoom,
          pitch: camera.pitch,
          heading: camera.heading,
          animationDuration: 500,
        });
      }
      
      locationModeHook.setMode(locationMode);
      savedCameraStateRef.current = null;
    }
  }, [overlay, historySheet, locationModeHook]);

  const handleOverlayPillPress = useCallback(() => {
    fitCameraToRecording(overlay.overlayRecording);
  }, [overlay.overlayRecording, fitCameraToRecording]);

  // Computed values
  const defaultRecordingName = saveModalSeed ? generateRecordingName(saveModalSeed) : '';

  // Animation interpolations
  const statsHeight = statsBarHeight || (60 + insets.bottom);
  const statsTranslateY = statsAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [statsHeight, 0],
  });
  const buttonsTranslateY = statsAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -statsHeight],
  });

  return (
    <View style={styles.container}>
      <Spinner
        visible={spinner}
        textContent={"Loading map..."}
        textStyle={styles.spinnerTextStyle}
        animation={"fade"}
        overlayColor={"rgba(46, 58, 82, 0.75)"}
      />

      <Mapbox.MapView
        style={styles.mapStyle}
        styleURL={MAP_CONFIG.styleURL}
        onDidFinishLoadingMap={mapSetup}
        onPress={onMapPress}
        onCameraChanged={onCameraChanged}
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
          <Mapbox.Terrain sourceID="mapbox-dem" style={{ exaggeration: 1.5 }} />
        </Mapbox.RasterDemSource>

        <Mapbox.Camera
          ref={cameraRef}
          minZoomLevel={MAP_CONFIG.minZoom}
          maxZoomLevel={MAP_CONFIG.maxZoom}
          maxBounds={boundsOverrideEnabled 
            ? { ne: [180, 90], sw: [-180, -90] }
            : {
                ne: [MAP_CONFIG.bounds.northEast.longitude, MAP_CONFIG.bounds.northEast.latitude],
                sw: [MAP_CONFIG.bounds.southWest.longitude, MAP_CONFIG.bounds.southWest.latitude],
              }
          }
          followUserLocation={!locationModeHook.isOff}
          followUserMode={locationModeHook.isCompass ? "compass" : "normal"}
          followZoomLevel={16}
          followPitch={is3DMode ? 45 : 0}
        />

        <Mapbox.LocationPuck
          pulsing={{ isEnabled: true }}
          puckBearingEnabled={true}
          puckBearing="heading"
        />

        <Mapbox.UserLocation
          visible={false}
          onUpdate={updateCurrentLocation}
        />

        <TrailsLayer ref={trailsLayerRef} />
        <AllTrailMarkers />

        {/* Route layers */}
        <OverlayRouteLayer coordinates={overlay.overlayRecording?.coordinates} />
        {historySheet.isDetail && (
          <HistoryDetailRouteLayer coordinates={historySheet.selectedRecording?.coordinates} />
        )}
        {recording.hasRoute && !historySheet.isDetail && (
          <CurrentRouteLayer coordinates={recording.displayCoordinates} />
        )}
      </Mapbox.MapView>

      {/* Legend */}
      <Legend onPress={handleLegendPress} topOffset={12 + insets.top} />

      {/* Overlay pill */}
      <OverlayPill
        recording={overlay.overlayRecording}
        animation={overlay.overlayAnimation}
        onPress={handleOverlayPillPress}
        onClear={overlay.clearOverlay}
        topOffset={12 + insets.top}
      />

      {/* Map control buttons - hidden when viewing history */}
      <MapControlButtons
        is3DMode={is3DMode}
        locationMode={locationModeHook.locationMode}
        onToggle3D={toggle3DMode}
        onCycleLocation={cycleLocationMode}
        onOpenHistory={handleOpenHistory}
        translateY={buttonsTranslateY}
        isViewingHistory={historySheet.isDetail}
      />

      {/* Recording controls - hidden when viewing history detail */}
      <RecordingControls
        recordingState={recording.recordingState}
        onStart={handleStartRecording}
        onPause={handlePauseRecording}
        onResume={handleResumeRecording}
        onDelete={handleDeleteRecording}
        onSave={handleOpenSaveModal}
        translateY={buttonsTranslateY}
        isViewingHistory={historySheet.isDetail}
      />

      {/* Save modal */}
      <SaveRecordingModal
        visible={showSaveModal}
        defaultName={defaultRecordingName}
        stats={{
          distance: recording.distance,
          elevationGain: recording.elevationGain,
          elapsedTime: recording.elapsedTime,
        }}
        onSave={handleSaveRecording}
        onCancel={handleCloseSaveModal}
        isSaving={isSavingRecording}
      />

      {/* Stats panel - slides up when recording */}
      <RecordingStatsBar
        distance={recording.distance}
        elapsedTime={recording.elapsedTime}
        elevationGain={recording.elevationGain}
        translateY={statsTranslateY}
        onLayout={(event) => {
          const { height } = event.nativeEvent.layout;
          if (height !== statsBarHeight) {
            setStatsBarHeight(height);
          }
        }}
      />

      {/* History bottom sheet */}
      <HistoryBottomSheet
        viewMode={historySheet.viewMode}
        recordings={savedRecordings}
        selectedRecording={historySheet.selectedRecording}
        onClose={handleCloseHistory}
        onSelectRecording={handleSelectHistoryRecording}
        onBackToList={handleBackToHistoryList}
        onDelete={handleDeleteSavedRecording}
        onAddAsOverlay={handleAddAsOverlay}
      />

      <Toast config={toastConfig} bottomOffset={22} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F7F7F7",
  },
  mapStyle: {
    flex: 1,
  },
  spinnerTextStyle: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: "500",
  },
});

export default LiveMap;
