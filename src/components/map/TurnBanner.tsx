import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { Line } from '../../services/RouteGuide';
import { colors, fonts, SCREEN_MARGIN, shadows } from '../../theme';
import { getInstruction } from '../../utils/instruction';
import type { TurnIcon } from '../../utils/turns';

/** In a square of 40. The walker comes from the bottom. */
const ARROWS: Record<TurnIcon, string> = {
  left: 'M30 36V22H8M16 13L7 22L16 31',
  right: 'M10 36V22H32M24 13L33 22L24 31',
  straight: 'M20 36V6M10 16L20 6L30 16',
  'keep-left': 'M24 37V25L11 12M10 25V11H24',
  'keep-right': 'M16 37V25L29 12M30 25V11H16',
  'sharp-left': 'M28 8V32L10 16M9 29V15H23',
  'sharp-right': 'M12 8V32L30 16M31 29V15H17',
  back: 'M12 36V16A8 8 0 0 1 28 16V32M20 24L28 33L36 24',
};
const ICON_SIZE = 38;
/** Room for it above whatever else is at the top of the map. */
export const TURN_BANNER_SPACE = 80;

interface Props {
  line: Line;
  onStop: () => void;
  topOffset: number;
}

/** What to do next on the route or the way back that they are following. */
export default function TurnBanner({ line, onStop, topOffset }: Props) {
  const { icon, words, name, distance } = getInstruction(line);

  return (
    <Animated.View
      style={[styles.banner, { top: topOffset }]}
      entering={FadeInUp.duration(220)}
    >
      <View style={styles.instruction} accessible accessibilityLiveRegion="polite">
        {icon === 'off-line' ? (
          <Ionicons name="alert-circle-outline" size={ICON_SIZE} color={colors.ink} />
        ) : (
          <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 40 40">
            <Path
              d={ARROWS[icon]}
              fill="none"
              stroke={colors.ink}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        )}
        <View style={styles.text}>
          <Text style={styles.words} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {words}
          </Text>
          <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={1.2}>
            {name}
          </Text>
        </View>
        {distance && (
          <Text style={styles.name} maxFontSizeMultiplier={1.2}>
            {distance}
          </Text>
        )}
      </View>
      <Pressable
        onPress={onStop}
        accessibilityRole="button"
        accessibilityLabel={line.kind === 'back' ? 'Stop showing the way back' : 'Stop following'}
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <Ionicons name="close" size={22} color={colors.slate} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: SCREEN_MARGIN,
    right: SCREEN_MARGIN,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
  instruction: {
    flex: 1,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  text: {
    flex: 1,
  },
  words: {
    fontSize: 15,
    color: colors.body,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    color: colors.ink,
  },
  close: {
    width: 44,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    backgroundColor: colors.frost,
  },
});
