import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, fonts } from '../../theme';

/** Quieter than a button, below the ones for what people usually want. */
export default function DeleteLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Delete recording"
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={styles.text}>Delete recording</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: 44,
    marginTop: 6,
    marginBottom: -8,
    paddingHorizontal: 16,
    alignSelf: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.red,
  },
});
