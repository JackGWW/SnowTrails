import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { colors, fonts, SCREEN_MARGIN, shadows } from '../../theme';
import type { LocationMode } from '../../types';

const LOCATION_ICONS = {
  off: 'navigate-outline',
  follow: 'navigate',
  compass: 'compass',
} as const;

const MOVE_MS = 280;

interface Props {
  is3DMode: boolean;
  locationMode: LocationMode;
  /** Whether the way back is on the map. */
  isGoingBack: boolean;
  onWayBack: () => void;
  onToggle3D: () => void;
  onCycleLocation: () => void;
  /** Left out when History has its own button elsewhere on the screen. */
  onOpenHistory?: () => void;
  onOpenKey: () => void;
  /** Height of whatever is along the bottom of the map. */
  bottomOffset: number;
}

/** Buttons for how the map is shown. They move to stay above the panel at the bottom. */
export default function MapControlButtons({
  is3DMode,
  locationMode,
  isGoingBack,
  onWayBack,
  onToggle3D,
  onCycleLocation,
  onOpenHistory,
  onOpenKey,
  bottomOffset,
}: Props) {
  return (
    <Animated.View
      style={[styles.container, { bottom: bottomOffset + SCREEN_MARGIN }]}
      layout={LinearTransition.duration(MOVE_MS)}
    >
      {onOpenHistory && (
        <ControlButton label="History" onPress={onOpenHistory} hasDivider>
          <Ionicons name="time-outline" size={24} color={colors.ink} />
        </ControlButton>
      )}
      <ControlButton label="Way back" onPress={onWayBack} hasDivider>
        <Ionicons
          name="return-up-back"
          size={25}
          color={isGoingBack ? colors.blue : colors.ink}
        />
      </ControlButton>
      <ControlButton label="Map key" onPress={onOpenKey} hasDivider>
        <Ionicons name="information-circle-outline" size={26} color={colors.ink} />
      </ControlButton>
      <ControlButton
        label={is3DMode ? 'Show map in 2D' : 'Show map in 3D'}
        onPress={onToggle3D}
        hasDivider
      >
        <Text style={styles.text} maxFontSizeMultiplier={1.2}>
          {is3DMode ? '2D' : '3D'}
        </Text>
      </ControlButton>
      <ControlButton label="Follow my location" onPress={onCycleLocation}>
        <Ionicons
          name={LOCATION_ICONS[locationMode]}
          size={23}
          color={locationMode === 'off' ? colors.ink : colors.blue}
        />
      </ControlButton>
    </Animated.View>
  );
}

interface ControlButtonProps {
  label: string;
  onPress: () => void;
  hasDivider?: boolean;
  children: ReactNode;
}

export function ControlButton({ label, onPress, hasDivider = false, children }: ControlButtonProps) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.button,
        hasDivider && styles.divider,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: SCREEN_MARGIN,
    borderRadius: 12,
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
  button: {
    width: 48,
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  pressed: {
    backgroundColor: colors.frost,
  },
  text: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.ink,
  },
});
