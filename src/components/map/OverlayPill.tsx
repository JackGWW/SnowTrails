import { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, useAnimatedValue } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';

interface Props {
  name: string;
  onPress: () => void;
  onClear: () => void;
  topOffset: number;
}

/** Shows which past recording is laid over the map. Slides in when it appears. */
function OverlayPill({ name, onPress, onClear, topOffset }: Props) {
  const animation = useAnimatedValue(0);

  useEffect(() => {
    Animated.spring(animation, {
      toValue: 1,
      useNativeDriver: true,
      tension: 100,
      friction: 12,
    }).start();
  }, [animation]);

  return (
    <Animated.View
      style={[
        styles.container,
        { top: topOffset },
        {
          opacity: animation,
          transform: [
            {
              translateY: animation.interpolate({
                inputRange: [0, 1],
                outputRange: [-20, 0],
              }),
            },
          ],
        },
      ]}
    >
      <Pressable
        onPress={onPress}
        ph-label="Overlay name"
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.content,
          pressed && styles.contentPressed,
        ]}
      >
        {({ pressed }) => (
          <>
            <View style={[styles.dot, pressed && styles.dotPressed]} />
            <Text style={[styles.text, pressed && styles.textPressed]} numberOfLines={1}>
              {name}
            </Text>
          </>
        )}
      </Pressable>
      <Pressable
        onPress={onClear}
        accessibilityRole="button"
        accessibilityLabel="Remove overlay"
        style={({ pressed }) => [
          styles.closeButton,
          pressed && styles.closeButtonPressed,
        ]}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        {({ pressed }) => (
          <Ionicons name="close" size={16} color={pressed ? colors.overlay : colors.muted} />
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 16,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  contentPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.97 }],
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.overlay,
    marginRight: 8,
  },
  dotPressed: {
    backgroundColor: '#3A7BC8',
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    marginRight: 6,
  },
  textPressed: {
    color: colors.overlay,
  },
  closeButton: {
    padding: 4,
    borderRadius: 10,
  },
  closeButtonPressed: {
    backgroundColor: 'rgba(74, 144, 217, 0.1)',
    transform: [{ scale: 0.9 }],
  },
});

export default OverlayPill;

