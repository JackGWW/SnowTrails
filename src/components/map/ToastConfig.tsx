import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Toast, { type ToastConfig } from 'react-native-toast-message';
import { colors } from '../../theme';

const TOAST_COLORS = {
  success: colors.green,
  error: colors.red,
  info: colors.blue,
};

type ToastType = keyof typeof TOAST_COLORS;

const TOAST_ICONS = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  info: 'information-circle',
} as const;

/**
 * Custom toast component matching app's design language.
 * Subtle floating pill with colored left accent and icon.
 */
function CustomToast({ type, text1, text2 }: { type: ToastType; text1?: string; text2?: string }) {
  const accentColor = TOAST_COLORS[type];
  const iconName = TOAST_ICONS[type];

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
    backgroundColor: colors.white,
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
    color: colors.ink,
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '400',
    color: colors.muted,
    marginTop: 1,
  },
});

/**
 * Toast configuration for react-native-toast-message.
 * Pass this to the Toast component's config prop.
 */
export const toastConfig: ToastConfig = {
  success: ({ text1, text2 }) => <CustomToast type="success" text1={text1} text2={text2} />,
  error: ({ text1, text2 }) => <CustomToast type="error" text1={text1} text2={text2} />,
  info: ({ text1, text2 }) => <CustomToast type="info" text1={text1} text2={text2} />,
};

export function showToast(type: ToastType, title: string, message?: string) {
  Toast.show({ type, text1: title, text2: message, position: 'bottom' });
}
