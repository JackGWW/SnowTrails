import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors, fonts, shadows } from '../../theme';

const VARIANTS = {
  primary: { text: colors.white, background: colors.blue, pressed: colors.bluePressed },
  secondary: { text: colors.ink, background: colors.frost, pressed: colors.frostPressed },
  /** For use directly over the map. */
  floating: { text: colors.ink, background: colors.white, pressed: colors.frost },
};

interface Props {
  label: string;
  onPress: () => void;
  variant?: keyof typeof VARIANTS;
  icon?: ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** A large labelled button, easy to hit with gloves on. */
export default function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  style,
}: Props) {
  const { text, background, pressed: pressedBackground } = VARIANTS[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      // Otherwise screen readers also read out the icon's character.
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? pressedBackground : background },
        variant === 'floating' && styles.floating,
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={22} color={text} />}
      <Text style={[styles.label, { color: text }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 56,
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  floating: {
    boxShadow: shadows.floating,
  },
  disabled: {
    opacity: 0.45,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 18,
  },
});
