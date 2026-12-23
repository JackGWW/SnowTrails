import type { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';

interface Props {
  icon: ComponentProps<typeof Ionicons>['name'];
  /** Read out by screen readers. */
  label: string;
  onPress: () => void;
}

/** A square button for the corner of a sheet, such as close or back. */
export default function IconButton({ icon, label, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={24} color={colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.frost,
  },
  pressed: {
    backgroundColor: colors.frostPressed,
  },
});
