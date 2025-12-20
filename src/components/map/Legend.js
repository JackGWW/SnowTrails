import React from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import { Image } from 'expo-image';

/**
 * Trail rating legend component.
 */
function Legend({ onPress, topOffset }) {
  return (
    <TouchableOpacity
      style={[styles.container, { top: topOffset }]}
      activeOpacity={1}
      onPress={onPress}
    >
      <Image
        source={require("../../../assets/legend.png")}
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

Legend.propTypes = {
  onPress: PropTypes.func.isRequired,
  topOffset: PropTypes.number.isRequired,
};

export default Legend;

