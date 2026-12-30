import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { REMINDER_TEXT, REMINDER_TITLE } from '../../services/hikeReminders';
import { colors, shadows } from '../../theme';
import { Button, SheetHeader, SheetModal } from '../ui';

interface Props {
  visible: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

/** Android also needs the permission to show the recording on the lock screen. iOS doesn't. */
const MESSAGE =
  Platform.OS === 'android'
    ? 'Get a reminder when your hike is over or if you leave your route, and see your hike on the lock screen.'
    : 'Get a reminder when your hike is over, or if you leave your route.';

/** Comes before the system's own question, which doesn't say what the notifications are for. */
export default function ReminderSheet({ visible, onAccept, onDecline }: Props) {
  return (
    <SheetModal visible={visible} onClose={onDecline}>
      <SheetHeader title="Forget to stop?" onClose={onDecline} />
      <Text style={styles.message}>{MESSAGE}</Text>

      <View style={styles.stage}>
        <View style={styles.notification} accessible>
          <Image source={require('../../../assets/icon.png')} style={styles.icon} />
          <View style={styles.text}>
            <Text style={styles.title}>{REMINDER_TITLE}</Text>
            <Text style={styles.body}>{REMINDER_TEXT}</Text>
          </View>
        </View>
      </View>

      <Button label="Turn on reminders" onPress={onAccept} />
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  message: {
    marginTop: 4,
    fontSize: 17,
    color: colors.body,
  },
  stage: {
    marginVertical: 20,
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: colors.woods,
  },
  notification: {
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 9,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  body: {
    fontSize: 15,
    color: colors.body,
  },
});
