import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';

/** Covers the map until it has loaded. */
export default function LoadingOverlay() {
  return (
    <View style={styles.container} accessibilityRole="progressbar">
      <ActivityIndicator size="large" color={colors.blue} />
      <Text style={styles.text}>Loading map</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: colors.frost,
  },
  text: {
    color: colors.slate,
    fontSize: 16,
    fontWeight: '500',
  },
});
