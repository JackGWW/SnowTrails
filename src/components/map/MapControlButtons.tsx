import { View, TouchableHighlight, Text, StyleSheet, Animated } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';
import type { LocationMode } from '../../types';

interface Props {
  is3DMode: boolean;
  locationMode: LocationMode;
  onToggle3D: () => void;
  onCycleLocation: () => void;
  onOpenHistory: () => void;
  translateY: Animated.AnimatedInterpolation<number>;
}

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
}: Props) {
  const getLocationIcon = () => {
    switch (locationMode) {
      case 'follow':
        return 'navigate';
      case 'compass':
        return 'compass';
      default:
        return 'navigate-outline';
    }
  };

  const locationIconColor = locationMode === 'off' ? colors.ink : colors.blue;

  return (
    <Animated.View style={[styles.container, { bottom: 24, transform: [{ translateY }] }]}>
      {/* History button */}
      <TouchableHighlight
        style={styles.button}
        activeOpacity={0.7}
        underlayColor="#F0F0F0"
        onPress={onOpenHistory}
        accessibilityRole="button"
        accessibilityLabel="Recording history"
      >
        <Ionicons name="analytics-outline" size={24} color={colors.ink} />
      </TouchableHighlight>

      {/* 3D toggle button */}
      <TouchableHighlight
        style={styles.button}
        activeOpacity={0.7}
        underlayColor="#F0F0F0"
        onPress={onToggle3D}
        accessibilityRole="button"
        accessibilityLabel={is3DMode ? 'Show map in 2D' : 'Show map in 3D'}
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
        accessibilityRole="button"
        accessibilityLabel="Follow my location"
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
    backgroundColor: colors.white,
  },
  terrainButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  terrainText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: 0.3,
  },
});

export default MapControlButtons;

