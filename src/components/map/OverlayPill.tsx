import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { colors, SCREEN_MARGIN, shadows } from '../../theme';

const HEIGHT = 44;

interface Props {
  name: string;
  onPress: () => void;
  onClear: () => void;
  topOffset: number;
  /** For taps, since the name can be a recording's. */
  phLabel: string;
  hint: string;
  clearLabel: string;
  /** Dashed, like a past recording on the map. */
  isDashed?: boolean;
}

/** Shows which past recording or suggested route is laid over the map. */
export default function OverlayPill({
  name,
  onPress,
  onClear,
  topOffset,
  phLabel,
  hint,
  clearLabel,
  isDashed = false,
}: Props) {
  return (
    <Animated.View
      style={[styles.position, { top: topOffset }]}
      pointerEvents="box-none"
      entering={FadeInUp.duration(220)}
    >
      <View style={styles.pill}>
        <Pressable
          onPress={onPress}
          ph-label={phLabel}
          accessibilityRole="button"
          accessibilityHint={hint}
          style={({ pressed }) => [styles.name, pressed && styles.pressed]}
        >
          {isDashed && (
            <View style={styles.dashes}>
              <View style={styles.dash} />
              <View style={styles.dash} />
            </View>
          )}
          <Text style={styles.text} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {name}
          </Text>
        </Pressable>
        <Pressable
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Ionicons name="close" size={20} color={colors.white} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  position: {
    position: 'absolute',
    left: SCREEN_MARGIN,
    right: SCREEN_MARGIN,
    alignItems: 'center',
  },
  pill: {
    maxWidth: 300,
    height: HEIGHT,
    flexDirection: 'row',
    borderRadius: HEIGHT / 2,
    overflow: 'hidden',
    backgroundColor: colors.blue,
    boxShadow: shadows.floating,
  },
  name: {
    flexShrink: 1,
    paddingLeft: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pressed: {
    backgroundColor: colors.bluePressed,
  },
  /** Matches how the route is drawn on the map. */
  dashes: {
    flexDirection: 'row',
    gap: 4,
  },
  dash: {
    width: 9,
    height: 4,
    backgroundColor: colors.white,
  },
  text: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.white,
  },
  close: {
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
