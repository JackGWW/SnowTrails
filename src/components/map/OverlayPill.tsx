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
}

/** Shows which past recording is laid over the map. Blue, like the route, because it is the user's own. */
export default function OverlayPill({ name, onPress, onClear, topOffset }: Props) {
  return (
    <Animated.View
      style={[styles.position, { top: topOffset }]}
      pointerEvents="box-none"
      entering={FadeInUp.duration(220)}
    >
      <View style={styles.pill}>
        <Pressable
          onPress={onPress}
          ph-label="Overlay name"
          accessibilityRole="button"
          accessibilityHint="Shows this route on the map"
          style={({ pressed }) => [styles.name, pressed && styles.pressed]}
        >
          <View style={styles.dashes}>
            <View style={styles.dash} />
            <View style={styles.dash} />
          </View>
          <Text style={styles.text} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {name}
          </Text>
        </Pressable>
        <Pressable
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel="Remove past route"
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
