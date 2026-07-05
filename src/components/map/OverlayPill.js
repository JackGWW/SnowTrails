import React from 'react';
import { View, Text, Pressable, StyleSheet, Animated } from 'react-native';
import PropTypes from 'prop-types';
import Ionicons from "@react-native-vector-icons/ionicons/static";

/**
 * Overlay indicator pill - shows when a past recording is overlaid on the map.
 */
function OverlayPill({ recording, animation, onPress, onClear, topOffset }) {
  if (!recording) return null;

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
        style={({ pressed }) => [
          styles.content,
          pressed && styles.contentPressed,
        ]}
      >
        {({ pressed }) => (
          <>
            <View style={[styles.dot, pressed && styles.dotPressed]} />
            <Text style={[styles.text, pressed && styles.textPressed]} numberOfLines={1}>
              {recording.name}
            </Text>
          </>
        )}
      </Pressable>
      <Pressable
        onPress={onClear}
        style={({ pressed }) => [
          styles.closeButton,
          pressed && styles.closeButtonPressed,
        ]}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        {({ pressed }) => (
          <Ionicons name="close" size={16} color={pressed ? '#4A90D9' : '#8E8E93'} />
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
    backgroundColor: '#FFFFFF',
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 16,
    shadowColor: '#000',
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
    backgroundColor: '#4A90D9',
    marginRight: 8,
  },
  dotPressed: {
    backgroundColor: '#3A7BC8',
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E3A52',
    marginRight: 6,
  },
  textPressed: {
    color: '#4A90D9',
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

OverlayPill.propTypes = {
  recording: PropTypes.shape({
    name: PropTypes.string.isRequired,
  }),
  animation: PropTypes.object.isRequired,
  onPress: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
  topOffset: PropTypes.number.isRequired,
};

OverlayPill.defaultProps = {
  recording: null,
};

export default OverlayPill;

