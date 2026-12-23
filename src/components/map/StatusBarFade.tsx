import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../../theme';

const FADE_HEIGHT = 20;

/** Keeps names on the map from running into the clock and battery. */
export default function StatusBarFade() {
  const insets = useSafeAreaInsets();
  const height = insets.top + FADE_HEIGHT;

  return (
    <Svg style={styles.fade} width="100%" height={height} pointerEvents="none">
      <Defs>
        <LinearGradient id="status-bar-fade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset={insets.top / height / 2} stopColor={colors.white} stopOpacity={0.92} />
          <Stop offset={1} stopColor={colors.white} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={height} fill="url(#status-bar-fade)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
