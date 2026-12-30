import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';
import Figure from './Figure';

export interface Stat {
  label: string;
  value: string;
  unit?: string;
}

const FONT_SIZES = { small: 24, medium: 28, large: 34 };

interface Props {
  stats: Stat[];
  size?: keyof typeof FONT_SIZES;
}

/** Figures side by side, each with its label below. */
export default function StatsRow({ stats, size = 'medium' }: Props) {
  return (
    <View style={styles.row}>
      {stats.map(({ label, value, unit }) => (
        <View
          key={label}
          style={styles.stat}
          accessible
          accessibilityLabel={`${label}: ${value} ${unit ?? ''}`.trim()}
        >
          <Figure value={`${value}${unit ?? ''}`} fontSize={FONT_SIZES[size]} />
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
  label: {
    fontSize: 14,
    color: colors.slate,
  },
});
