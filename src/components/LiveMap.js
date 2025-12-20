import React, { useState, useEffect, useRef, useCallback } from "react";
import { StyleSheet, View, TouchableHighlight, TouchableOpacity, Text, Animated, Alert, Linking, Platform } from "react-native";
import Mapbox from "@rnmapbox/maps";
import Spinner from "react-native-loading-spinner-overlay";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Image } from 'expo-image';
import Toast from 'react-native-toast-message';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';

// Polyline components for all trails
import AllTrails from "./trails/AllTrails";
import CustomMarker from "./markers/CustomMarker";
import {
  requestForegroundPermissions,
  startTracking,
  stopTracking,
  subscribeToLocationUpdates,
  calculateTotalDistance,
  calculateElevationGain,
  formatDistance,
  formatElevation,
} from '../services/LocationTracker';
import { createGPSFilter } from '../services/GPSFilter';
import { uploadRecording } from '../services/RecordingUploadService';
import {
  saveRecording,
  getAllRecordings,
  deleteRecording,
} from '../services/RecordingStorageService';
import { generateRecordingName } from '../utils/recordingNameGenerator';
import { MAP_CONFIG } from '../utils/mapConfig';
import { getMarkerSizeForZoom } from '../utils/markerUtils';
import SaveRecordingModal from './recordings/SaveRecordingModal';
import HistoryBottomSheet from './recordings/HistoryBottomSheet';

// Set Mapbox access token
Mapbox.setAccessToken("pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg");

let circleIcon = require("../../assets/trailMarkers/circle.svg")
let squareIcon = require("../../assets/trailMarkers/square.svg")
let diamondIcon = require("../../assets/trailMarkers/diamond.svg")
let benchIcon = require("../../assets/trailMarkers/bench.png")
let invisibleIcon = require("../../assets/trailMarkers/invisible.png")

// Recording states
const RecordingStateEnum = {
  IDLE: 'idle',
  RECORDING: 'recording',
  PAUSED: 'paused',
};

// History view states
const HistoryViewMode = {
  HIDDEN: 'hidden',   // Sheet not visible
  LIST: 'list',       // Sheet showing recording list
  DETAIL: 'detail',   // Viewing single recording on map
};

const MAP_BOUNDS = MAP_CONFIG.bounds;

// Format time with smart hours display
function formatTime(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Calculate bounds from coordinates for camera fitting
function getBoundsFromCoordinates(coordinates) {
  if (!coordinates || coordinates.length === 0) return null;

  let minLat = coordinates[0].latitude;
  let maxLat = coordinates[0].latitude;
  let minLon = coordinates[0].longitude;
  let maxLon = coordinates[0].longitude;

  coordinates.forEach((coord) => {
    minLat = Math.min(minLat, coord.latitude);
    maxLat = Math.max(maxLat, coord.latitude);
    minLon = Math.min(minLon, coord.longitude);
    maxLon = Math.max(maxLon, coord.longitude);
  });

  return { northEast: [maxLon, maxLat], southWest: [minLon, minLat] };
}

function LiveMap() {
  const insets = useSafeAreaInsets();

  // Map state
  const [spinner, setSpinner] = useState(true);
  const [zoomLevel, setZoomLevel] = useState(15);
  const [currentLatitude, setCurrentLatitude] = useState(44.519);
  const [currentLongitude, setCurrentLongitude] = useState(-80.352);
  const [is3DMode, setIs3DMode] = useState(false);
  const [isUserInBounds, setIsUserInBounds] = useState(false);
  const [boundsOverrideEnabled, setBoundsOverrideEnabled] = useState(false);

  // Location tracking mode: 'off' | 'follow' | 'compass'
  const [locationMode, setLocationMode] = useState('off');

  // Hidden marker state
  const [hiddenMarkerLatitude, setHiddenMarkerLatitude] = useState(44.518);
  const [hiddenMarkerLongitude, setHiddenMarkerLongitude] = useState(-80.353);
  const [hiddenMarkerName, setHiddenMarkerName] = useState("");
  const [hiddenMarkerDescription, setHiddenMarkerDescription] = useState("");

  // Recording state
  const [recordingState, setRecordingState] = useState(RecordingStateEnum.IDLE);
  const [coordinates, setCoordinates] = useState([]);
  const [currentRoutePosition, setCurrentRoutePosition] = useState(null);
  const [distance, setDistance] = useState(0);
  const [elevationGain, setElevationGain] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [historyViewMode, setHistoryViewMode] = useState(HistoryViewMode.HIDDEN);
  const [selectedHistoryRecording, setSelectedHistoryRecording] = useState(null);
  const [savedRecordings, setSavedRecordings] = useState([]);
  const [saveModalSeed, setSaveModalSeed] = useState(null);
  const [isSavingRecording, setIsSavingRecording] = useState(false);
  const [statsBarHeight, setStatsBarHeight] = useState(0);
  const [overlayRecording, setOverlayRecording] = useState(null);

  // Animation for stats panel
  const statsAnimation = useRef(new Animated.Value(0)).current;
  const overlayPillAnimation = useRef(new Animated.Value(0)).current;

  // Refs
  const cameraRef = useRef(null);
  const hiddenMarkerRef = useRef(null);
  const markerIconCache = useRef(new Map());
  const startTimeRef = useRef(null);
  const pausedTimeRef = useRef(0);
  const timerRef = useRef(null);
  const unsubscribeRef = useRef(null);
  const gpsFilterRef = useRef(createGPSFilter());
  const legendTapCountRef = useRef(0);
  const legendTapTimeoutRef = useRef(null);
  const savedCameraStateRef = useRef(null); // Saves camera state when viewing history

  // Static data
  const coordinateMapping = useRef(require('../../data/coordinate_mapping.json')).current;
  const trailMapping = useRef(require('../../data/trail_mapping.json')).current;

  const isWithinBounds = useCallback((lat, lon) => {
    if (boundsOverrideEnabled) {
      return true;
    }

    return (
      lat >= MAP_BOUNDS.southWest.latitude &&
      lat <= MAP_BOUNDS.northEast.latitude &&
      lon >= MAP_BOUNDS.southWest.longitude &&
      lon <= MAP_BOUNDS.northEast.longitude
    );
  }, [boundsOverrideEnabled]);

  // Animate stats panel based on recording state
  useEffect(() => {
    const isActive = recordingState !== RecordingStateEnum.IDLE;
    Animated.spring(statsAnimation, {
      toValue: isActive ? 1 : 0,
      useNativeDriver: true,
      tension: 80,
      friction: 12,
    }).start();
  }, [recordingState, statsAnimation]);

  // Animate overlay pill when overlay changes
  useEffect(() => {
    Animated.spring(overlayPillAnimation, {
      toValue: overlayRecording ? 1 : 0,
      useNativeDriver: true,
      tension: 100,
      friction: 12,
    }).start();
  }, [overlayRecording, overlayPillAnimation]);

  // Update timer every second while recording
  useEffect(() => {
    if (recordingState === RecordingStateEnum.RECORDING) {
      timerRef.current = setInterval(() => {
        const now = Date.now();
        const elapsed = Math.floor((now - startTimeRef.current) / 1000) + pausedTimeRef.current;
        setElapsedTime(elapsed);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [recordingState]);

  // Handle new location updates for recording
  const handleLocationUpdate = useCallback(
    (location) => {
      const filter = gpsFilterRef.current ?? createGPSFilter();
      gpsFilterRef.current = filter;

      const { displayCoordinate, recordedCoordinate } =
        filter.processSample(location);

      if (displayCoordinate) {
        setCurrentRoutePosition(displayCoordinate);
      }

      if (recordingState !== RecordingStateEnum.RECORDING) return;

      if (recordedCoordinate) {
        setCoordinates((prev) => {
          const newCoords = [...prev, recordedCoordinate];
          setDistance(calculateTotalDistance(newCoords));
          setElevationGain(calculateElevationGain(newCoords));
          return newCoords;
        });
      }
    },
    [recordingState]
  );

  // Subscribe to location updates when recording starts
  useEffect(() => {
    if (recordingState === RecordingStateEnum.RECORDING) {
      unsubscribeRef.current = subscribeToLocationUpdates(handleLocationUpdate);
    }

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, [recordingState, handleLocationUpdate]);

  useEffect(() => {
    return () => {
      if (legendTapTimeoutRef.current) {
        clearTimeout(legendTapTimeoutRef.current);
      }
    };
  }, []);



  const enableLocationPermissions = async () => {
    let { status } = await Location.requestForegroundPermissionsAsync();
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
          centerCoordinate: withinBounds
            ? [userLon, userLat]
            : [-80.351933, 44.519949],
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

  const updateZoomLevel = async () => {
    if (!cameraRef.current) return;

    try {
      const zoom = await cameraRef.current.getZoom();
      if (zoom) {
        setZoomLevel(zoom);
      }
    } catch (error) {
      console.warn('Could not get camera zoom:', error);
    }
  };

  const updateCurrentLocation = (location) => {
    if (location && location.coords) {
      const lat = location.coords.latitude;
      const lon = location.coords.longitude;
      const inBounds = isWithinBounds(lat, lon);

      setCurrentLatitude(lat);
      setCurrentLongitude(lon);
      setIsUserInBounds(inBounds);

      if (locationMode !== 'off' && !inBounds) {
        setLocationMode('off');
      }
    } else {
      console.warn("updateCurrentLocation: location is undefined or invalid", location);
    }
  };

  const updateHiddenMarker = (coordinateKey) => {
    let coordinateInfo = coordinateMapping[coordinateKey];
    let trailInfo = trailMapping[coordinateInfo.trail];
    let trailName = trailInfo.name;
    let trailDescription = trailInfo.description;

    if (trailDescription === "") {
      trailDescription = null;
    }

    setHiddenMarkerLatitude(coordinateInfo.lat);
    setHiddenMarkerLongitude(coordinateInfo.lon);
    setHiddenMarkerName(trailName);
    setHiddenMarkerDescription(trailDescription);

    setTimeout(() => {
      if (hiddenMarkerRef.current) {
        hiddenMarkerRef.current.displayTrailName(false);
      }
    }, 10);
  };

  const createIconDescriptor = (source, size) => {
    const roundedSize = Math.max(1, Math.round(size));
    return Object.freeze({
      source,
      width: roundedSize,
      height: roundedSize,
    });
  };

  const getMarkerImages = () => {
    const size = getMarkerSizeForZoom(zoomLevel);

    if (markerIconCache.current.has(size)) {
      return markerIconCache.current.get(size);
    }

    const icons = {
      "Circle": createIconDescriptor(circleIcon, size),
      "Square": createIconDescriptor(squareIcon, size),
      "Diamond": createIconDescriptor(diamondIcon, size),
      "Bench": createIconDescriptor(benchIcon, size * 1.2),
      "Invisible": createIconDescriptor(invisibleIcon, 1),
    };

    markerIconCache.current.set(size, icons);
    return icons;
  };

  const getCoordinateKey = (coordinate, latDecimals, longDecimals) => {
    return coordinate.latitude.toFixed(latDecimals) + "," + coordinate.longitude.toFixed(longDecimals);
  };

  // Cycle through location modes: off -> follow -> compass -> follow -> ...
  // Panning sets it back to off
  const cycleLocationMode = () => {
    if (cameraRef.current) {
      if (locationMode === 'off') {
        // Don't enable location tracking if user is outside map bounds
        if (!isUserInBounds) {
          Toast.show({
            type: 'info',
            text1: 'Outside map area',
            text2: 'Location tracking is only available within the trail area',
            position: 'bottom',
          });
          return;
        }
        // off -> follow
        cameraRef.current.setCamera({
          centerCoordinate: [currentLongitude, currentLatitude],
          animationDuration: 500,
        });
        setLocationMode('follow');
      } else if (locationMode === 'follow') {
        // follow -> compass
        setLocationMode('compass');
      } else {
        // compass -> follow
        setLocationMode('follow');
      }
    }
  };

  const onCameraChanged = (state) => {
    if (locationMode !== 'off' && state.gestures && state.gestures.isGestureActive) {
      setLocationMode('off');
    }
    // Update zoom level in real-time during camera changes
    if (state.properties?.zoom) {
      setZoomLevel(state.properties.zoom);
    }
  };

  const toggle3DMode = () => {
    const newMode = !is3DMode;
    setIs3DMode(newMode);

    if (cameraRef.current) {
      cameraRef.current.setCamera({
        pitch: newMode ? 45 : 0,
        animationDuration: 500,
      });
    }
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


  const onMapPress = (event) => {
    const { geometry } = event;
    if (!geometry || !geometry.coordinates) return;

    const coordinate = {
      latitude: geometry.coordinates[1],
      longitude: geometry.coordinates[0]
    };

    let coordinateKey = getCoordinateKey(coordinate, 4, 4);
    if (coordinateKey in coordinateMapping) {
      updateHiddenMarker(coordinateKey);
      return;
    }

    coordinateKey = getCoordinateKey(coordinate, 4, 3);
    if (coordinateKey in coordinateMapping) {
      updateHiddenMarker(coordinateKey);
      return;
    }

    coordinateKey = getCoordinateKey(coordinate, 3, 4);
    if (coordinateKey in coordinateMapping) {
      updateHiddenMarker(coordinateKey);
      return;
    }

    coordinateKey = getCoordinateKey(coordinate, 3, 3);
    if (coordinateKey in coordinateMapping) {
      updateHiddenMarker(coordinateKey);
      return;
    }

    if (hiddenMarkerRef.current) {
      hiddenMarkerRef.current.hideCallout();
    }
  };

  // Recording handlers
  const handleStartRecording = async () => {
    // Don't allow recording if user is outside map bounds
    if (!isUserInBounds) {
      Toast.show({
        type: 'info',
        text1: 'Outside map area',
        text2: 'Recording is only available within the trail area',
        position: 'bottom',
      });
      return;
    }

    const permResult = await requestForegroundPermissions();
    if (!permResult.granted) {
      Alert.alert(
        'Location Permission Required',
        'Location access is required to record your snowshoe route.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => Linking.openSettings()
          }
        ]
      );
      return;
    }

    const started = await startTracking();
    if (!started) {
      Toast.show({
        type: 'error',
        text1: 'Failed to start recording',
        text2: 'Could not start location tracking',
        position: 'bottom',
      });
      return;
    }

    gpsFilterRef.current = createGPSFilter();
    setCurrentRoutePosition(null);

    startTimeRef.current = Date.now();
    pausedTimeRef.current = 0;
    setRecordingState(RecordingStateEnum.RECORDING);
    setLocationMode('compass'); // Auto-enable compass mode when recording starts
  };

  const handlePauseRecording = async () => {
    await stopTracking();
    pausedTimeRef.current = elapsedTime;
    setRecordingState(RecordingStateEnum.PAUSED);
  };

  const handleResumeRecording = async () => {
    const started = await startTracking();
    if (!started) {
      Toast.show({
        type: 'error',
        text1: 'Failed to resume recording',
        position: 'bottom',
      });
      return;
    }

    startTimeRef.current = Date.now();
    setRecordingState(RecordingStateEnum.RECORDING);
  };

  const resetRecordingSession = async () => {
    await stopTracking();
    setRecordingState(RecordingStateEnum.IDLE);
    setCoordinates([]);
    setCurrentRoutePosition(null);
    setDistance(0);
    setElevationGain(0);
    setElapsedTime(0);
    startTimeRef.current = null;
    pausedTimeRef.current = 0;
    gpsFilterRef.current = createGPSFilter();
  };

  const loadRecordingsFromStorage = async () => {
    const result = await getAllRecordings();
    if (result.success) {
      setSavedRecordings(result.data);
    }
  };

  useEffect(() => {
    loadRecordingsFromStorage();
  }, []);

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
    const recording = {
      id: Crypto.randomUUID(),
      name: trimmedName,
      date: timestamp,
      coordinates,
      stats: {
        distance,
        elevationGain,
        elapsedTime,
      },
    };

    const result = await saveRecording(recording);
    if (!result.success) {
      Toast.show({
        type: 'error',
        text1: 'Failed to save recording',
        position: 'bottom',
      });
      setIsSavingRecording(false);
      return;
    }

    if (distance >= 100) {
      uploadRecording(coordinates, {
        distance,
        elevationGain,
        elapsedTime,
        timestamp,
      }).catch((error) => {
        console.error('[LiveMap] Upload promise rejected:', error);
      });
    }

    await resetRecordingSession();
    await loadRecordingsFromStorage();

    handleCloseSaveModal();
    setHistoryViewMode(HistoryViewMode.LIST);
    setIsSavingRecording(false);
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

  // Helper to fit camera to recording bounds
  const fitCameraToRecording = useCallback((recording) => {
    if (recording?.coordinates?.length > 0 && cameraRef.current) {
      const bounds = getBoundsFromCoordinates(recording.coordinates);
      if (bounds) {
        cameraRef.current.fitBounds(bounds.northEast, bounds.southWest, 80, 500);
      }
    }
  }, []);

  // History sheet handlers
  const handleOpenHistory = useCallback(() => {
    // Save current camera state and location mode
    savedCameraStateRef.current = {
      locationMode,
    };
    setHistoryViewMode(HistoryViewMode.LIST);
  }, [locationMode]);

  const handleSelectHistoryRecording = useCallback((recording) => {
    setSelectedHistoryRecording(recording);
    setHistoryViewMode(HistoryViewMode.DETAIL);

    // Disable location tracking when viewing a recording
    setLocationMode('off');

    // Delay camera fit to ensure locationMode update has been processed
    // and Camera component re-rendered with followUserLocation={false}
    setTimeout(() => {
      fitCameraToRecording(recording);
    }, 50);
  }, [fitCameraToRecording]);

  const handleBackToHistoryList = useCallback(() => {
    setHistoryViewMode(HistoryViewMode.LIST);
    setSelectedHistoryRecording(null);
  }, []);

  const handleCloseHistory = useCallback(() => {
    setHistoryViewMode(HistoryViewMode.HIDDEN);
    setSelectedHistoryRecording(null);

    // Restore previous location mode
    if (savedCameraStateRef.current) {
      setLocationMode(savedCameraStateRef.current.locationMode);
      savedCameraStateRef.current = null;
    }
  }, []);

  const handleAddAsOverlay = useCallback((recording) => {
    setOverlayRecording(recording);
    setHistoryViewMode(HistoryViewMode.HIDDEN);
    setSelectedHistoryRecording(null);

    // Restore previous location mode
    if (savedCameraStateRef.current) {
      setLocationMode(savedCameraStateRef.current.locationMode);
      savedCameraStateRef.current = null;
    }
  }, []);

  const handleOverlayPillPress = useCallback(() => {
    // Navigate to show the overlay recording
    fitCameraToRecording(overlayRecording);
  }, [overlayRecording, fitCameraToRecording]);

  const handleClearOverlay = () => {
    setOverlayRecording(null);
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
            console.log('[LiveMap] Delete recording pressed', {
              distance: `${distance.toFixed(1)}m`,
              coords: coordinates.length,
              willUpload: distance >= 100,
            });

            // Silent upload if distance >= 100m (fire-and-forget)
            if (distance >= 100) {
              console.log('[LiveMap] Triggering upload before deletion...');
              uploadRecording(coordinates, {
                distance,
                elevationGain,
                elapsedTime,
                timestamp: startTimeRef.current,
              }).catch(err => {
                // Silent error - don't block deletion
                console.error('[LiveMap] Upload promise rejected:', err);
              });
            } else {
              console.log('[LiveMap] Skipping upload (distance < 100m)');
            }

            // Existing deletion logic
            await resetRecordingSession();
          },
        },
      ]
    );
  };

  // Convert coordinates to GeoJSON format for Mapbox
  const displayCoordinates =
    recordingState === RecordingStateEnum.RECORDING &&
    currentRoutePosition &&
    coordinates.length > 0
      ? [...coordinates, currentRoutePosition]
      : coordinates;

  const routeGeoJSON = {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: displayCoordinates.map((coord) => [coord.longitude, coord.latitude]),
    },
  };

  const hasRoute = displayCoordinates.length > 1;

  // Overlay route GeoJSON (dashed blue line)
  const overlayRouteGeoJSON = overlayRecording?.coordinates?.length > 1 ? {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: overlayRecording.coordinates.map((coord) => [coord.longitude, coord.latitude]),
    },
  } : null;

  // Selected history recording GeoJSON (for DETAIL view)
  const selectedHistoryGeoJSON = selectedHistoryRecording?.coordinates?.length > 1 ? {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: selectedHistoryRecording.coordinates.map((coord) => [coord.longitude, coord.latitude]),
    },
  } : null;
  const markerImages = getMarkerImages();
  const zoomLevelStr = zoomLevel.toFixed(2);
  const defaultRecordingName = saveModalSeed
    ? generateRecordingName(saveModalSeed)
    : '';

  // Stats panel animation - use measured height to avoid platform drift.
  const statsHeight = statsBarHeight || (60 + insets.bottom);
  const statsPaddingBottom =
    Platform.OS === 'ios'
      ? Math.max(0, insets.bottom - 20)
      : Math.min(10, insets.bottom - 5);
  const statsTranslateY = statsAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [statsHeight, 0],
  });

  // Buttons animate up with the stats panel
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
        onMapIdle={updateZoomLevel}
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
          <Mapbox.Terrain
            sourceID="mapbox-dem"
            style={{ exaggeration: 1.5 }}
          />
        </Mapbox.RasterDemSource>

        <Mapbox.Camera
          ref={cameraRef}
          minZoomLevel={MAP_CONFIG.minZoom}
          maxZoomLevel={MAP_CONFIG.maxZoom}
          maxBounds={[
            [MAP_CONFIG.bounds.southWest.longitude, MAP_CONFIG.bounds.southWest.latitude],
            [MAP_CONFIG.bounds.northEast.longitude, MAP_CONFIG.bounds.northEast.latitude]
          ]}
          followUserLocation={locationMode !== 'off'}
          followUserMode={locationMode === 'compass' ? "compass" : "normal"}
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
          onUpdate={(location) => updateCurrentLocation(location)}
        />

        <AllTrails zoomLevel={zoomLevelStr} markerImages={markerImages} />

        <CustomMarker
          zoomLevel={zoomLevelStr}
          location={{ latitude: 44.512641029432416, longitude: -80.363259455189109 }}
          trailName={"The Bench"}
          trailDescription={"Lookout point"}
          icon={markerImages["Bench"]}
          id={"6"}
        />
        <CustomMarker
          zoomLevel={"0"}
          location={{ latitude: hiddenMarkerLatitude, longitude: hiddenMarkerLongitude }}
          trailName={hiddenMarkerName}
          trailDescription={hiddenMarkerDescription}
          icon={markerImages["Invisible"]}
          id={"12"}
          ref={hiddenMarkerRef}
          key={hiddenMarkerLatitude}
          tappable={false}
        />

        {/* Overlay route line (past recording) - dashed blue line */}
        {overlayRouteGeoJSON && (
          <Mapbox.ShapeSource id="overlay-route-source" shape={overlayRouteGeoJSON}>
            <Mapbox.LineLayer
              id="overlay-route-line"
              style={{
                lineColor: '#4A90D9',
                lineWidth: 3,
                lineOpacity: 0.85,
                lineCap: 'round',
                lineJoin: 'round',
                lineDasharray: [6, 4],
              }}
            />
          </Mapbox.ShapeSource>
        )}

        {/* Selected history recording route - shown in DETAIL mode */}
        {historyViewMode === HistoryViewMode.DETAIL && selectedHistoryGeoJSON && (
          <Mapbox.ShapeSource id="history-detail-source" shape={selectedHistoryGeoJSON}>
            <Mapbox.LineLayer
              id="history-detail-line"
              style={{
                lineColor: '#FF6B35',
                lineWidth: 4,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </Mapbox.ShapeSource>
        )}

        {/* Recorded route line (current recording) - hide when viewing history detail */}
        {hasRoute && historyViewMode !== HistoryViewMode.DETAIL && (
          <Mapbox.ShapeSource id="recorded-route-source" shape={routeGeoJSON}>
            <Mapbox.LineLayer
              id="recorded-route-line"
              style={{
                lineColor: '#FF6B35',
                lineWidth: 4,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </Mapbox.ShapeSource>
        )}
      </Mapbox.MapView>

      {/* Top left, trail rating legend */}
      <TouchableOpacity
        style={[styles.legendContainer, { top: 12 + insets.top }]}
        activeOpacity={1}
        onPress={handleLegendPress}
      >
        <Image
          source={require("../../assets/legend.png")}
          style={styles.legend}
          contentFit="contain"
        />
      </TouchableOpacity>

      {/* Overlay indicator pill */}
      {overlayRecording && (
        <Animated.View
          style={[
            styles.overlayPill,
            { top: 12 + insets.top },
            {
              opacity: overlayPillAnimation,
              transform: [{
                translateY: overlayPillAnimation.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-20, 0],
                }),
              }],
            },
          ]}
        >
          <TouchableOpacity
            onPress={handleOverlayPillPress}
            style={styles.overlayPillContent}
            activeOpacity={0.7}
          >
            <View style={styles.overlayPillDot} />
            <Text style={styles.overlayPillText} numberOfLines={1}>
              {overlayRecording.name}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleClearOverlay}
            style={styles.overlayPillClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={16} color="#8E8E93" />
          </TouchableOpacity>
        </Animated.View>
      )}

      {/* Right side buttons - hide when history is open */}
      {historyViewMode === HistoryViewMode.HIDDEN && (
        <Animated.View style={[styles.rightButtonsContainer, { bottom: 24, transform: [{ translateY: buttonsTranslateY }] }]}>
          {/* History button */}
          <TouchableHighlight
            style={styles.mapButton}
            activeOpacity={0.7}
            underlayColor="#F0F0F0"
            onPress={handleOpenHistory}
          >
            <Ionicons name="analytics-outline" size={24} color="#2E3A52" />
          </TouchableHighlight>
          {/* 3D toggle button */}
          <TouchableHighlight
            style={styles.mapButton}
            activeOpacity={0.7}
            underlayColor="#F0F0F0"
            onPress={toggle3DMode}
          >
            <View style={styles.terrainButton}>
              <Text style={styles.terrainButtonText}>
                {is3DMode ? '2D' : '3D'}
              </Text>
            </View>
          </TouchableHighlight>

          {/* Location button - cycles through: off -> follow -> compass */}
          <TouchableHighlight
            style={styles.mapButton}
            activeOpacity={0.7}
            underlayColor="#F0F0F0"
            onPress={cycleLocationMode}
          >
            <Ionicons
              name={locationMode === 'off' ? "navigate-outline" : locationMode === 'follow' ? "navigate" : "compass"}
              size={24}
              color={locationMode === 'off' ? "#2E3A52" : "#007AFF"}
            />
          </TouchableHighlight>
        </Animated.View>
      )}

      {/* Recording controls - centered at bottom, hidden when viewing history */}
      {historyViewMode === HistoryViewMode.HIDDEN && (
        <Animated.View style={[styles.recordingControlsContainer, { bottom: 24, transform: [{ translateY: buttonsTranslateY }] }]}>
          {recordingState === RecordingStateEnum.IDLE && (
            <TouchableOpacity
              style={styles.recordButton}
              onPress={handleStartRecording}
              activeOpacity={0.8}
            >
              <Ionicons name="radio-button-on" size={20} color="#FF3B30" />
              <Text style={styles.recordButtonText}>Record</Text>
            </TouchableOpacity>
          )}

          {recordingState === RecordingStateEnum.RECORDING && (
            <TouchableOpacity
              style={styles.pauseButton}
              onPress={handlePauseRecording}
              activeOpacity={0.8}
            >
              <Ionicons name="pause" size={28} color="#FFFFFF" />
            </TouchableOpacity>
          )}

          {recordingState === RecordingStateEnum.PAUSED && (
            <View style={styles.pausedControlsContainer}>
              <TouchableOpacity
                style={styles.deleteButton}
                onPress={handleDeleteRecording}
                activeOpacity={0.8}
              >
                <Ionicons name="trash-outline" size={20} color="#FF3B30" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.resumeButton}
                onPress={handleResumeRecording}
                activeOpacity={0.8}
              >
                <Ionicons name="play" size={28} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleOpenSaveModal}
                activeOpacity={0.8}
              >
                <Ionicons name="save-outline" size={20} color="#007AFF" />
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      )}

      <SaveRecordingModal
        visible={showSaveModal}
        defaultName={defaultRecordingName}
        stats={{ distance, elevationGain, elapsedTime }}
        onSave={handleSaveRecording}
        onCancel={handleCloseSaveModal}
        isSaving={isSavingRecording}
      />

      {/* Stats panel - slides up when recording, hidden when history is open */}
      {historyViewMode === HistoryViewMode.HIDDEN && (
        <Animated.View
          style={[
            styles.statsBar,
            {
              paddingBottom: statsPaddingBottom,
              transform: [{ translateY: statsTranslateY }],
            }
          ]}
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            if (height !== statsBarHeight) {
              setStatsBarHeight(height);
            }
          }}
        >
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{formatDistance(distance)}</Text>
            <Text style={styles.statLabel}>km</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{formatTime(elapsedTime)}</Text>
            <Text style={styles.statLabel}>time</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{formatElevation(elevationGain)}</Text>
            <Text style={styles.statLabel}>m<Ionicons name="arrow-up" size={12} color="#8E8E93" /></Text>
          </View>
        </Animated.View>
      )}

      {/* History bottom sheet - rendered last to appear on top */}
      <HistoryBottomSheet
        viewMode={historyViewMode}
        recordings={savedRecordings}
        selectedRecording={selectedHistoryRecording}
        onClose={handleCloseHistory}
        onSelectRecording={handleSelectHistoryRecording}
        onBackToList={handleBackToHistoryList}
        onDelete={handleDeleteSavedRecording}
        onAddAsOverlay={handleAddAsOverlay}
      />
      <Toast />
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
  legendContainer: {
    position: "absolute",
    left: 12,
    height: 90,
    width: 90,
  },
  legend: {
    height: 90,
    width: 90,
  },
  rightButtonsContainer: {
    position: "absolute",
    right: 16,
    gap: 12,
  },
  mapButton: {
    height: 48,
    width: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  mapButtonActive: {
    backgroundColor: "#2E3A52",
  },
  terrainButton: {
    alignItems: "center",
    justifyContent: "center",
  },
  terrainButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#2E3A52",
    letterSpacing: 0.3,
  },
  locationButtonIcon: {
    height: 24,
    width: 24,
  },
  spinnerTextStyle: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: "500",
  },
  recordingControlsContainer: {
    position: "absolute",
    alignSelf: "center",
    alignItems: "center",
    overflow: "visible",
  },
  recordButton: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  recordButtonOuter: {
    height: 25,
    width: 25,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#FF3B30",
  },
  recordButtonInner: {
    height: 15,
    width: 15,
    borderRadius: 8,
    backgroundColor: "#FF3B30",
  },
  recordButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#2E3A52",
    marginLeft: 8,
  },
  pauseButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: "#FF9500",
    alignItems: "center",
    justifyContent: "center",
  },
  pausedControlsContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: 200,
  },
  deleteButton: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#FF3B30",
  },
  saveButton: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#007AFF",
  },
  resumeButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: "#34C759",
    alignItems: "center",
    justifyContent: "center",
  },
  statsBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  statItem: {
    alignItems: "center",
    flex: 1,
  },
  statValue: {
    fontSize: 28,
    fontWeight: "700",
    color: "#2E3A52",
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 13,
    color: "#8E8E93",
    marginTop: 2,
    fontWeight: "500",
  },
  statDivider: {
    width: 1,
    height: 36,
    backgroundColor: "#E5E5EA",
  },
  overlayPill: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  overlayPillContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  overlayPillDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#4A90D9",
    marginRight: 8,
  },
  overlayPillText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2E3A52",
    marginRight: 6,
  },
  overlayPillClose: {
    padding: 4,
  },
});

export default LiveMap;
