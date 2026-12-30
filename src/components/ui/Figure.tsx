import { StyleSheet, Text } from 'react-native';
import { colors, fonts } from '../../theme';

/** Units are smaller than the digits: "4.2km", "1h 20min". */
const UNIT_SCALE = 0.55;

/** A number to read at a glance, with its unit. */
export default function Figure({ value, fontSize }: { value: string; fontSize: number }) {
  return (
    <Text
      style={[styles.figure, { fontSize }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={1.2}
    >
      {value.split(/([a-z]+)/).map((part, i) =>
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
  );
}

const styles = StyleSheet.create({
  figure: {
    fontFamily: fonts.bold,
    // Keeps the timer from jittering as its digits change.
    fontVariant: ['tabular-nums'],
    color: colors.ink,
  },
});
