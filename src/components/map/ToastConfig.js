import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from "@react-native-vector-icons/ionicons/static";

const TOAST_COLORS = {
  success: '#34C759',
  error: '#FF3B30',
  info: '#007AFF',
};

const TOAST_ICONS = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  info: 'information-circle',
};

/**
 * Custom toast component matching app's design language.
 * Subtle floating pill with colored left accent and icon.
 */
function CustomToast({ type, text1, text2 }) {
  const accentColor = TOAST_COLORS[type] || TOAST_COLORS.info;
  const iconName = TOAST_ICONS[type] || TOAST_ICONS.info;

  return (
    <View style={styles.container}>
      <View style={[styles.accent, { backgroundColor: accentColor }]} />
      <View style={styles.iconContainer}>
        <Ionicons name={iconName} size={18} color={accentColor} />
      </View>
      <View style={styles.textContainer}>
        {text1 && <Text style={styles.title} numberOfLines={1}>{text1}</Text>}
        {text2 && <Text style={styles.subtitle} numberOfLines={1}>{text2}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    borderRadius: 10,
    paddingVertical: 8,
    paddingRight: 14,
    overflow: 'hidden',
  },
  accent: {
    width: 3,
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
  },
  iconContainer: {
    marginLeft: 10,
    marginRight: 8,
  },
  textContainer: {
    flex: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: '500',
    color: '#2E3A52',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '400',
    color: '#8E8E93',
    marginTop: 1,
  },
});

/**
 * Toast configuration for react-native-toast-message.
 * Pass this to the Toast component's config prop.
 */
export const toastConfig = {
  success: (props) => <CustomToast type="success" {...props} />,
  error: (props) => <CustomToast type="error" {...props} />,
  info: (props) => <CustomToast type="info" {...props} />,
};

export default toastConfig;

