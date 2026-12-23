import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import IconButton from './IconButton';

interface Props {
  title: string;
  onClose: () => void;
  onTitlePress?: () => void;
}

export default function SheetHeader({ title, onClose, onTitlePress }: Props) {
  return (
    <View style={styles.header}>
      <Text
        style={styles.title}
        numberOfLines={2}
        maxFontSizeMultiplier={1.3}
        onPress={onTitlePress}
        suppressHighlighting
        accessibilityRole="header"
      >
        {title}
      </Text>
      <IconButton icon="close" label="Close" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 26,
    color: colors.ink,
  },
});
