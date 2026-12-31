import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Animated, {
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useGuide } from '../../hooks/useGuide';
import type { Line } from '../../services/RouteGuide';
import { colors, fonts, SCREEN_MARGIN, shadows } from '../../theme';
import { getInstruction, type Instruction } from '../../utils/instruction';
import { wrapAngle, type TurnIcon } from '../../utils/turns';

/** In a square of 40. The walker comes from the bottom. */
const ARROWS: Record<Exclude<TurnIcon, 'junction'>, string> = {
  left: 'M30 36V22H8M16 13L7 22L16 31',
  right: 'M10 36V22H32M24 13L33 22L24 31',
  straight: 'M20 36V6M10 16L20 6L30 16',
  'slight-left': 'M24 37V25L11 12M10 25V11H24',
  'slight-right': 'M16 37V25L29 12M30 25V11H16',
  'sharp-left': 'M28 8V32L10 16M9 29V15H23',
  'sharp-right': 'M12 8V32L30 16M31 29V15H17',
  back: 'M12 36V16A8 8 0 0 1 28 16V32M20 24L28 33L36 24',
};
/** For where an arrow could send them the wrong way. */
const PICTURES = {
  'set-off': 'walk-outline',
  away: 'location-outline',
  junction: 'git-branch-outline',
} as const satisfies Record<Exclude<Instruction['icon'], keyof typeof ARROWS>, string>;
const ICON_SIZE = 38;
/** About as often as the compass reports, so that the arrow turns smoothly. */
const POINTER_MS = 150;
/** Room for it above whatever else is at the top of the map. */
export const TURN_BANNER_SPACE = 80;

interface Props {
  line: Line;
  onStop: () => void;
  topOffset: number;
}

function Arrow({ icon }: { icon: keyof typeof ARROWS }) {
  return (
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
  );
}

/** Keeps pointing at the same place while they turn. */
function Pointer({ degrees }: { degrees: number }) {
  const rotation = useSharedValue(degrees);
  useEffect(() => {
    const current = rotation.get();
    // The short way round.
    rotation.set(
      withTiming(current + wrapAngle(degrees - current), { duration: POINTER_MS })
    );
  }, [degrees, rotation]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.get()}deg` }] }));
  return (
    <Animated.View style={style}>
      <Arrow icon="straight" />
    </Animated.View>
  );
}

function InstructionIcon({ icon, pointer }: Pick<Instruction, 'icon' | 'pointer'>) {
  if (pointer !== null) return <Pointer degrees={pointer} />;
  if (icon in ARROWS) return <Arrow icon={icon as keyof typeof ARROWS} />;
  const name = PICTURES[icon as keyof typeof PICTURES];
  return <Ionicons name={name} size={ICON_SIZE} color={colors.ink} />;
}

/** What to do next on the route or the way back that they are following. */
export default function TurnBanner({ line, onStop, topOffset }: Props) {
  const position = useGuide((state) => state.position);
  const heading = useGuide((state) => state.heading);
  const { icon, pointer, words, name, distance } = getInstruction(line, { position, heading });

  return (
    <Animated.View
      style={[styles.banner, { top: topOffset }]}
      entering={FadeInUp.duration(220)}
    >
      <View style={styles.instruction} accessible accessibilityLiveRegion="polite">
        <InstructionIcon icon={icon} pointer={pointer} />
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
