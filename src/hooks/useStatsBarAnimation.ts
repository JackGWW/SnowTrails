import { useEffect, useState } from 'react';
import { Animated, useAnimatedValue, type LayoutChangeEvent } from 'react-native';

const ESTIMATED_HEIGHT = 80;

/** Slides the stats bar up from the bottom, moving the map buttons out of its way. */
export function useStatsBarAnimation(isVisible: boolean) {
  const progress = useAnimatedValue(0);
  const [height, setHeight] = useState(ESTIMATED_HEIGHT);

  useEffect(() => {
    Animated.spring(progress, {
      toValue: isVisible ? 1 : 0,
      useNativeDriver: true,
      tension: 80,
      friction: 12,
    }).start();
  }, [isVisible, progress]);

  return {
    barTranslateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }),
    buttonsTranslateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }),
    handleBarLayout: (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height),
  };
}
