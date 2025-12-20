import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  Alert,
  TouchableOpacity,
  Animated,
  Dimensions,
} from 'react-native';
import PropTypes from 'prop-types';
import Mapbox from '@rnmapbox/maps';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import RecordingListItem from './components/RecordingListItem';
import RecordingStats from './components/RecordingStats';
import AllTrails from '../trails/AllTrails';
import CustomMarker from '../markers/CustomMarker';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const circleIcon = require('../../../assets/trailMarkers/circle.svg');
const squareIcon = require('../../../assets/trailMarkers/square.svg');
const diamondIcon = require('../../../assets/trailMarkers/diamond.svg');
const benchIcon = require('../../../assets/trailMarkers/bench.png');
const invisibleIcon = require('../../../assets/trailMarkers/invisible.png');

const MAP_CONFIG = {
  styleURL:
    'https://api.mapbox.com/styles/v1/jackgww/ckixum56n651w19npcrja4rnq?access_token=pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg',
  bounds: {
    northEast: { latitude: 44.539, longitude: -80.328 },
    southWest: { latitude: 44.507, longitude: -80.398 },
  },
  minZoom: 14,
  maxZoom: 18,
  defaultZoom: 15,
};

const getBoundsFromCoordinates = (coordinates) => {
  if (!coordinates || coordinates.length === 0) {
    return null;
  }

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

  return {
    northEast: [maxLon, maxLat],
    southWest: [minLon, minLat],
  };
};

const formatRecordingDate = (timestamp) => {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

function RecordingHistoryScreen({
  visible,
  recordings,
  onClose,
  onDelete,
  onShowOnMap,
}) {
  const insets = useSafeAreaInsets();
  const [selectedRecording, setSelectedRecording] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [longitudeDelta, setLongitudeDelta] = useState(0.011);
  
  const cameraRef = useRef(null);
  const markerIconCache = useRef(new Map());
  const listPanelAnim = useRef(new Animated.Value(0)).current; // 0 = list visible, 1 = list hidden

  // Reset state when modal closes
  useEffect(() => {
    if (!visible) {
      setSelectedRecording(null);
      setMapReady(false);
      listPanelAnim.setValue(0);
    }
  }, [visible, listPanelAnim]);

  // Animate list panel when selection changes
  useEffect(() => {
    Animated.spring(listPanelAnim, {
      toValue: selectedRecording ? 1 : 0,
      useNativeDriver: true,
      tension: 65,
      friction: 11,
    }).start();
  }, [selectedRecording, listPanelAnim]);

  // Fit camera to selected recording
  useEffect(() => {
    if (!selectedRecording || !mapReady || !cameraRef.current) {
      return;
    }

    const coordinates = selectedRecording.coordinates || [];
    if (coordinates.length === 0) return;

    // Small delay to let animation start
    const timeout = setTimeout(() => {
      if (coordinates.length === 1) {
        cameraRef.current.setCamera({
          centerCoordinate: [coordinates[0].longitude, coordinates[0].latitude],
          zoomLevel: 16,
          animationDuration: 500,
        });
      } else {
        const bounds = getBoundsFromCoordinates(coordinates);
        if (bounds) {
          cameraRef.current.fitBounds(bounds.northEast, bounds.southWest, 80, 500);
        }
      }
    }, 100);

    return () => clearTimeout(timeout);
  }, [selectedRecording, mapReady]);

  const handleDelete = useCallback((recording, animateDelete) => {
    Alert.alert(
      'Delete Recording',
      'Delete this recording? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            animateDelete(() => onDelete(recording.id));
          },
        },
      ]
    );
  }, [onDelete]);

  const handleSelectRecording = useCallback((recording) => {
    setSelectedRecording(recording);
  }, []);

  const handleBackToList = useCallback(() => {
    setSelectedRecording(null);
  }, []);

  const handleShowOnMap = useCallback(() => {
    if (selectedRecording) {
      onShowOnMap(selectedRecording);
    }
  }, [selectedRecording, onShowOnMap]);

  // Map helper functions
  const getMarkerSize = (delta) => {
    switch (true) {
      case (delta < 0.0025): return 35;
      case (delta < 0.003): return 32;
      case (delta < 0.0035): return 29;
      case (delta < 0.0042): return 26;
      case (delta < 0.005): return 23;
      case (delta < 0.0065): return 20;
      case (delta < 0.008): return 18;
      case (delta < 0.01): return 16;
      case (delta < 0.0119): return 14;
      case (delta < 0.0187): return 11;
      case (delta < 0.02): return 10;
      case (delta < 0.025): return 9;
      default: return 8;
    }
  };

  const createIconDescriptor = (source, size) => {
    const roundedSize = Math.max(1, Math.round(size));
    return Object.freeze({
      source,
      width: roundedSize,
      height: roundedSize,
    });
  };

  const getMarkerImages = useCallback(() => {
    const size = getMarkerSize(longitudeDelta);

    if (markerIconCache.current.has(size)) {
      return markerIconCache.current.get(size);
    }

    const icons = {
      Circle: createIconDescriptor(circleIcon, size),
      Square: createIconDescriptor(squareIcon, size),
      Diamond: createIconDescriptor(diamondIcon, size),
      Bench: createIconDescriptor(benchIcon, size * 1.2),
      Invisible: createIconDescriptor(invisibleIcon, 1),
    };

    markerIconCache.current.set(size, icons);
    return icons;
  }, [longitudeDelta]);

  const updateRegion = useCallback(async () => {
    if (!cameraRef.current) return;

    try {
      const cameraZoom = await cameraRef.current.getZoom();
      const zoom = cameraZoom || MAP_CONFIG.defaultZoom;
      const delta = 360 / Math.pow(2, zoom);
      setLongitudeDelta(delta);
    } catch (error) {
      console.warn('Could not get camera zoom:', error);
    }
  }, []);

  // Route GeoJSON for selected recording
  const routeGeoJSON = useMemo(() => {
    if (!selectedRecording?.coordinates || selectedRecording.coordinates.length === 0) {
      return null;
    }

    return {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: selectedRecording.coordinates.map((coord) => [
          coord.longitude,
          coord.latitude,
        ]),
      },
    };
  }, [selectedRecording]);

  const markerImages = getMarkerImages();
  const longitudeDeltaStr = longitudeDelta.toFixed(5);
  const boundsConfig = [
    [MAP_CONFIG.bounds.southWest.longitude, MAP_CONFIG.bounds.southWest.latitude],
    [MAP_CONFIG.bounds.northEast.longitude, MAP_CONFIG.bounds.northEast.latitude],
  ];

  // Animation interpolations - slide left/right
  const listTranslateX = listPanelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -SCREEN_WIDTH],
  });

  const detailOpacity = listPanelAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 0, 1],
  });

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={selectedRecording ? handleBackToList : onClose}
    >
      <GestureHandlerRootView style={styles.container}>
        {/* Map Layer - Always rendered when modal is visible */}
        <View style={styles.mapContainer}>
          <Mapbox.MapView
            style={styles.map}
            styleURL={MAP_CONFIG.styleURL}
            attributionEnabled={false}
            logoEnabled={false}
            compassEnabled={false}
            scaleBarEnabled={false}
            onDidFinishLoadingMap={() => {
              setMapReady(true);
              updateRegion();
            }}
            onMapIdle={updateRegion}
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
              maxBounds={boundsConfig}
              zoomLevel={MAP_CONFIG.defaultZoom}
              centerCoordinate={[-80.363, 44.523]}
            />

            <Mapbox.LocationPuck
              pulsing={{ isEnabled: true }}
              puckBearingEnabled={true}
              puckBearing="heading"
            />

            <Mapbox.UserLocation visible={false} />

            <AllTrails longitudeDelta={longitudeDeltaStr} markerImages={markerImages} />

            <CustomMarker
              longitudeDelta={longitudeDeltaStr}
              location={{ latitude: 44.512641029432416, longitude: -80.363259455189109 }}
              trailName="The Bench"
              trailDescription="Lookout point"
              icon={markerImages.Bench}
              id="6"
            />

            {/* Selected recording route overlay */}
            {routeGeoJSON && (
              <Mapbox.ShapeSource id="recording-route" shape={routeGeoJSON}>
                <Mapbox.LineLayer
                  id="recording-route-line"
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
        </View>

        {/* List Panel - Slides left when recording is selected */}
        <Animated.View
          style={[
            styles.listPanel,
            {
              transform: [{ translateX: listTranslateX }],
            },
          ]}
          pointerEvents={selectedRecording ? 'none' : 'auto'}
        >
          {/* White background extending to top of screen */}
          <View style={[styles.listPanelBackground, { paddingTop: insets.top }]}>
            <View style={styles.header}>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.iconButtonPressed,
                ]}
                android_ripple={{ color: '#E5E5EA', borderless: true }}
              >
                <Ionicons name="close" size={24} color="#2E3A52" />
              </Pressable>
              <Text style={styles.title}>Recording History</Text>
              <View style={styles.headerSpacer} />
            </View>
          </View>

          <FlatList
            data={recordings}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <RecordingListItem
                recording={item}
                onPress={() => handleSelectRecording(item)}
                onDelete={handleDelete}
              />
            )}
            contentContainerStyle={[
              styles.listContent,
              recordings.length === 0 && styles.emptyList,
              { paddingBottom: insets.bottom + 24 },
            ]}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Ionicons name="time-outline" size={36} color="#C7C7CC" />
                <Text style={styles.emptyTitle}>No recordings yet</Text>
                <Text style={styles.emptyText}>
                  Save a recording to see it here.
                </Text>
              </View>
            }
          />
        </Animated.View>

        {/* Detail Header - Appears when recording is selected */}
        <Animated.View
          style={[
            styles.detailHeader,
            {
              paddingTop: insets.top + 12,
              opacity: detailOpacity,
            },
          ]}
          pointerEvents={selectedRecording ? 'auto' : 'none'}
        >
          <TouchableOpacity onPress={handleBackToList} style={styles.iconButton}>
            <Ionicons name="chevron-back" size={24} color="#2E3A52" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerName} numberOfLines={1}>
              {selectedRecording?.name}
            </Text>
            <Text style={styles.headerDate}>
              {formatRecordingDate(selectedRecording?.date)}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </Animated.View>

        {/* Floating pill button - above stats panel */}
        <Animated.View
          style={[
            styles.floatingButtonContainer,
            {
              bottom: insets.bottom + 100,
              opacity: detailOpacity,
            },
          ]}
          pointerEvents={selectedRecording ? 'auto' : 'none'}
        >
          <TouchableOpacity
            style={styles.showOnMapPill}
            onPress={handleShowOnMap}
            activeOpacity={0.8}
          >
            <Ionicons name="map-outline" size={18} color="#4A90D9" />
            <Text style={styles.showOnMapPillText}>Show on Map</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* Stats panel - overlays the map */}
        <Animated.View
          style={[
            styles.detailPanel,
            {
              paddingBottom: insets.bottom + 12,
              opacity: detailOpacity,
              transform: [{
                translateY: listPanelAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [100, 0],
                }),
              }],
            },
          ]}
          pointerEvents={selectedRecording ? 'auto' : 'none'}
        >
          <RecordingStats stats={selectedRecording?.stats} compact />
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F7F7',
  },
  mapContainer: {
    ...StyleSheet.absoluteFillObject,
  },
  map: {
    flex: 1,
  },
  // List panel styles
  listPanel: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#F7F7F7',
  },
  listPanelBackground: {
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
    backgroundColor: '#FFFFFF',
  },
  iconButton: {
    height: 36,
    width: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F2F6',
    overflow: 'hidden',
  },
  iconButtonPressed: {
    backgroundColor: '#E5E5EA',
    transform: [{ scale: 0.95 }],
  },
  headerSpacer: {
    width: 36,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '700',
    color: '#2E3A52',
  },
  listContent: {
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: 0,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 18,
    fontWeight: '700',
    color: '#2E3A52',
  },
  emptyText: {
    marginTop: 6,
    fontSize: 14,
    color: '#8E8E93',
    textAlign: 'center',
  },
  // Detail header styles
  detailHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2E3A52',
  },
  headerDate: {
    marginTop: 2,
    fontSize: 12,
    color: '#8E8E93',
  },
  // Floating button styles
  floatingButtonContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  showOnMapPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  showOnMapPillText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E3A52',
    marginLeft: 8,
  },
  // Stats panel styles
  detailPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
});

RecordingHistoryScreen.propTypes = {
  visible: PropTypes.bool.isRequired,
  recordings: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      date: PropTypes.number.isRequired,
      coordinates: PropTypes.arrayOf(
        PropTypes.shape({
          latitude: PropTypes.number.isRequired,
          longitude: PropTypes.number.isRequired,
        })
      ),
      stats: PropTypes.shape({
        distance: PropTypes.number,
        elevationGain: PropTypes.number,
        elapsedTime: PropTypes.number,
      }),
    })
  ),
  onClose: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
};

RecordingHistoryScreen.defaultProps = {
  recordings: [],
};

export default RecordingHistoryScreen;
