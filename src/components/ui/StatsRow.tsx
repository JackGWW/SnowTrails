import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';

export interface Stat {
  label: string;
  value: string;
  unit?: string;
}

const FONT_SIZES = { small: 24, medium: 28, large: 34 };
/** Units are smaller than the digits: "4.2km", "1h 20min". */
const UNIT_SCALE = 0.55;

interface Props {
  stats: Stat[];
  size?: keyof typeof FONT_SIZES;
}

/** Figures side by side, each with its label below. */
export default function StatsRow({ stats, size = 'medium' }: Props) {
  const fontSize = FONT_SIZES[size];

  return (
    <View style={styles.row}>
      {stats.map(({ label, value, unit }) => (
        <View
          key={label}
          style={styles.stat}
          accessible
          accessibilityLabel={`${label}: ${value} ${unit ?? ''}`.trim()}
        >
          <Text
            style={[styles.value, { fontSize }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
          >
            {`${value}${unit ?? ''}`.split(/([a-z]+)/).map((part, i) =>
              // Every other part is letters.
              i % 2 === 0 ? (
                part
              ) : (
                <Text key={i} style={{ fontSize: fontSize * UNIT_SCALE }}>
                  {part}
                </Text>
              )
            )}
          </Text>
          <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.4}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  stat: {
    flex: 1,
  },
  value: {
    fontFamily: fonts.bold,
    // Keeps the timer from jittering as its digits change.
    fontVariant: ['tabular-nums'],
    color: colors.ink,
  },
  label: {
    fontSize: 14,
    color: colors.slate,
  },
});
