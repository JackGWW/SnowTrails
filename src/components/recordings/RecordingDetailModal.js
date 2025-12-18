import React, { useMemo, useRef, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import PropTypes from 'prop-types';
import Mapbox from '@rnmapbox/maps';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import RecordingStats from './components/RecordingStats';
import AllTrails from '../trails/AllTrails';
import CustomMarker from '../markers/CustomMarker';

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

function RecordingDetailModal({ visible, recording, onClose }) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef(null);
  const markerIconCache = useRef(new Map());
  const [mapReady, setMapReady] = useState(false);
  const [longitudeDelta, setLongitudeDelta] = useState(0.011);

  const routeGeoJSON = useMemo(() => {
    if (!recording?.coordinates || recording.coordinates.length === 0) {
      return null;
    }

    return {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: recording.coordinates.map((coord) => [
          coord.longitude,
          coord.latitude,
        ]),
      },
    };
  }, [recording]);

  useEffect(() => {
    if (!recording || !mapReady || !visible) {
      return;
    }

    const coordinates = recording.coordinates || [];

    if (!cameraRef.current || coordinates.length === 0) {
      return;
    }

    if (coordinates.length === 1) {
      cameraRef.current.setCamera({
        centerCoordinate: [
          coordinates[0].longitude,
          coordinates[0].latitude,
        ],
        zoomLevel: 15,
        animationDuration: 0,
      });
      return;
    }

    const bounds = getBoundsFromCoordinates(coordinates);
    if (!bounds) return;

    cameraRef.current.fitBounds(
      bounds.northEast,
      bounds.southWest,
      60,
      0
    );
  }, [recording, mapReady, visible]);

  useEffect(() => {
    if (!visible) {
      setMapReady(false);
    }
  }, [visible]);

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

  const getMarkerImages = () => {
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
  };

  const updateRegion = async () => {
    if (!cameraRef.current) return;

    try {
      const cameraZoom = await cameraRef.current.getZoom();
      const zoom = cameraZoom || MAP_CONFIG.defaultZoom;
      const delta = 360 / Math.pow(2, zoom);
      setLongitudeDelta(delta);
    } catch (error) {
      console.warn('Could not get camera zoom:', error);
    }
  };

  if (!recording) {
    return null;
  }

  const markerImages = getMarkerImages();
  const longitudeDeltaStr = longitudeDelta.toFixed(5);
  const boundsConfig = [
    [MAP_CONFIG.bounds.southWest.longitude, MAP_CONFIG.bounds.southWest.latitude],
    [MAP_CONFIG.bounds.northEast.longitude, MAP_CONFIG.bounds.northEast.latitude],
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={styles.iconButton}>
            <Ionicons name="chevron-back" size={24} color="#2E3A52" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerName}>{recording.name}</Text>
            <Text style={styles.headerDate}>{formatRecordingDate(recording.date)}</Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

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

        <View style={[styles.detailPanel, { paddingBottom: insets.bottom + 12 }]}
        >
          <RecordingStats stats={recording.stats} compact />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F7F7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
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
  },
  headerSpacer: {
    width: 36,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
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
  mapContainer: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  detailPanel: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 5,
  },
});

RecordingDetailModal.propTypes = {
  visible: PropTypes.bool.isRequired,
  recording: PropTypes.shape({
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
  }),
  onClose: PropTypes.func.isRequired,
};

RecordingDetailModal.defaultProps = {
  recording: null,
};

export default RecordingDetailModal;
