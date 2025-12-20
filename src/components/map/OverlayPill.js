import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import PropTypes from 'prop-types';
import { Ionicons } from '@expo/vector-icons';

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
      <TouchableOpacity
        onPress={onPress}
        style={styles.content}
        activeOpacity={0.7}
      >
        <View style={styles.dot} />
        <Text style={styles.text} numberOfLines={1}>
          {recording.name}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onClear}
        style={styles.closeButton}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <Ionicons name="close" size={16} color="#8E8E93" />
      </TouchableOpacity>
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
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4A90D9',
    marginRight: 8,
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E3A52',
    marginRight: 6,
  },
  closeButton: {
    padding: 4,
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

