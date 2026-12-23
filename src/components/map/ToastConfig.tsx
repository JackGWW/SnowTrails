import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Toast, { type ToastConfig } from 'react-native-toast-message';
import { colors, fonts, SCREEN_MARGIN, shadows } from '../../theme';

const TOASTS = {
  success: { color: colors.green, icon: 'checkmark-circle' },
  error: { color: colors.red, icon: 'alert-circle' },
  info: { color: colors.blue, icon: 'information-circle' },
} as const;

type ToastType = keyof typeof TOASTS;

function CustomToast({ type, text1, text2 }: { type: ToastType; text1?: string; text2?: string }) {
  const { color, icon } = TOASTS[type];

  return (
    <View style={styles.container} accessibilityRole="alert">
      <Ionicons name={icon} size={24} color={color} />
      <View style={styles.text}>
        {text1 && <Text style={styles.title}>{text1}</Text>}
        {text2 && <Text style={styles.message}>{text2}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    marginHorizontal: SCREEN_MARGIN,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
  text: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.ink,
  },
  message: {
    marginTop: 1,
    fontSize: 14,
    color: colors.slate,
  },
});

/** For the Toast component's config prop. */
export const toastConfig: ToastConfig = {
  success: ({ text1, text2 }) => <CustomToast type="success" text1={text1} text2={text2} />,
  error: ({ text1, text2 }) => <CustomToast type="error" text1={text1} text2={text2} />,
  info: ({ text1, text2 }) => <CustomToast type="info" text1={text1} text2={text2} />,
};

export function showToast(type: ToastType, title: string, message?: string) {
  Toast.show({ type, text1: title, text2: message, position: 'top' });
}
