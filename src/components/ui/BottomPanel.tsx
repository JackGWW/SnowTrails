import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { colors, SHEET_RADIUS, shadows } from '../../theme';

const DURATION_MS = 280;

interface Props {
  children: ReactNode;
  /** Lets things floating over the map keep out of the way. */
  onHeightChange: (height: number) => void;
}

/** A panel along the bottom of the map. The map above it can still be used. */
export default function BottomPanel({ children, onHeightChange }: Props) {
  return (
    <Animated.View
      style={styles.position}
      entering={SlideInDown.duration(DURATION_MS).easing(Easing.out(Easing.cubic))}
      exiting={SlideOutDown.duration(DURATION_MS)}
      onLayout={({ nativeEvent }) => onHeightChange(nativeEvent.layout.height)}
    >
      <View style={styles.panel}>{children}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  position: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  panel: {
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: colors.white,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    boxShadow: shadows.sheet,
  },
});
