import type { ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet } from 'react-native';
import {
  KeyboardAvoidingView,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  interpolate,
  SlideInDown,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, SHEET_RADIUS } from '../../theme';

const BOTTOM_PADDING = 16;

interface Props {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A sheet that dims the rest of the screen until it is closed. */
export default function SheetModal({ visible, onClose, children }: Props) {
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();

  // The keyboard covers the safe area, so the space for it isn't needed while typing.
  const paddingStyle = useAnimatedStyle(() => ({
    paddingBottom: interpolate(
      progress.get(),
      [0, 1],
      [insets.bottom + BOTTOM_PADDING, BOTTOM_PADDING]
    ),
  }));

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <Pressable
          style={styles.scrim}
          onPress={onClose}
          accessible={false}
          ph-label="Sheet backdrop"
        />
        <Animated.View
          style={[styles.sheet, paddingStyle]}
          entering={SlideInDown.duration(280).easing(Easing.out(Easing.cubic))}
          accessibilityViewIsModal
        >
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  sheet: {
    maxHeight: '88%',
    paddingTop: 20,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
  },
});
