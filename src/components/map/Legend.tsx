import { useRef } from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';

const TAP_WINDOW_MS = 800;

interface Props {
  /** A hidden gesture used for testing. */
  onTripleTap: () => void;
  topOffset: number;
}

/** Trail difficulty ratings. */
function Legend({ onTripleTap, topOffset }: Props) {
  const taps = useRef({ count: 0, lastTime: 0 });

  const handlePress = () => {
    const now = Date.now();
    const { count, lastTime } = taps.current;
    const newCount = now - lastTime <= TAP_WINDOW_MS ? count + 1 : 1;
    taps.current = { count: newCount % 3, lastTime: now };
    if (newCount === 3) onTripleTap();
  };

  return (
    <TouchableOpacity
      style={[styles.container, { top: topOffset }]}
      activeOpacity={1}
      onPress={handlePress}
      accessibilityLabel="Trail rating legend"
    >
      <Image
        source={require('../../../assets/legend.png')}
        style={styles.image}
        contentFit="contain"
      />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 12,
    height: 90,
    width: 90,
  },
  image: {
    height: 90,
    width: 90,
  },
});

export default Legend;

