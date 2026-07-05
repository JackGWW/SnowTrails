import React from 'react';
import { View, TouchableHighlight, Text, StyleSheet, Animated } from 'react-native';
import PropTypes from 'prop-types';
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { LocationMode } from '../../utils/constants';

/**
 * Map control buttons - history, 3D toggle, location mode.
 */
function MapControlButtons({
  is3DMode,
  locationMode,
  onToggle3D,
  onCycleLocation,
  onOpenHistory,
  translateY,
  isViewingHistory,
}) {
  const getLocationIcon = () => {
    switch (locationMode) {
      case LocationMode.FOLLOW:
        return 'navigate';
      case LocationMode.COMPASS:
        return 'compass';
      default:
        return 'navigate-outline';
    }
  };

  const locationIconColor = locationMode === LocationMode.OFF ? '#2E3A52' : '#007AFF';

  // Hide all buttons when viewing historical recordings
  if (isViewingHistory) {
    return null;
  }

  return (
    <Animated.View style={[styles.container, { bottom: 24, transform: [{ translateY }] }]}>
      {/* History button */}
      <TouchableHighlight
        style={styles.button}
        activeOpacity={0.7}
        underlayColor="#F0F0F0"
        onPress={onOpenHistory}
      >
        <Ionicons name="analytics-outline" size={24} color="#2E3A52" />
      </TouchableHighlight>

      {/* 3D toggle button */}
      <TouchableHighlight
        style={styles.button}
        activeOpacity={0.7}
        underlayColor="#F0F0F0"
        onPress={onToggle3D}
      >
        <View style={styles.terrainButton}>
          <Text style={styles.terrainText}>{is3DMode ? '2D' : '3D'}</Text>
        </View>
      </TouchableHighlight>

      {/* Location button */}
      <TouchableHighlight
        style={styles.button}
        activeOpacity={0.7}
        underlayColor="#F0F0F0"
        onPress={onCycleLocation}
      >
        <Ionicons name={getLocationIcon()} size={24} color={locationIconColor} />
      </TouchableHighlight>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 16,
    gap: 12,
  },
  button: {
    height: 48,
    width: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  terrainButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  terrainText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2E3A52',
    letterSpacing: 0.3,
  },
});

MapControlButtons.propTypes = {
  is3DMode: PropTypes.bool.isRequired,
  locationMode: PropTypes.oneOf([
    LocationMode.OFF,
    LocationMode.FOLLOW,
    LocationMode.COMPASS,
  ]).isRequired,
  onToggle3D: PropTypes.func.isRequired,
  onCycleLocation: PropTypes.func.isRequired,
  onOpenHistory: PropTypes.func.isRequired,
  translateY: PropTypes.object.isRequired,
  isViewingHistory: PropTypes.bool,
};

export default MapControlButtons;

