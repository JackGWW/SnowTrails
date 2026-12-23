import { useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { PostHogMaskView } from 'posthog-react-native';
import Animated, { useAnimatedStyle, interpolate } from 'react-native-reanimated';
import { colors } from '../../theme';
import type { RecordingStats } from '../../types';
import { StatsSummary } from '../map';

interface Props {
  visible: boolean;
  defaultName: string;
  stats: RecordingStats;
  onSave: (name: string) => void;
  onCancel: () => void;
  isSaving: boolean;
  hasFailed: boolean;
}

function SaveRecordingModal({
  visible,
  defaultName,
  stats,
  onSave,
  onCancel,
  isSaving,
  hasFailed,
}: Props) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(defaultName);
  const { progress } = useReanimatedKeyboardAnimation();
  
  // Smoothly animate padding: full safe area when closed, minimal when keyboard open
  const animatedActionsStyle = useAnimatedStyle(() => ({
    paddingBottom: interpolate(progress.value, [0, 1], [insets.bottom + 16, 16]),
  }));

  const handleSave = () => {
    onSave(name.trim() || defaultName);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
        keyboardVerticalOffset={0}
      >
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onCancel}
          accessible={false}
          ph-label="Save form backdrop"
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onCancel}
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.title}>Save Recording</Text>
            <View style={styles.headerSpacer} />
          </View>

          <View style={styles.content}>
            <Text style={styles.label}>Recording name</Text>
            {/* Hides what is typed from session replay. */}
            <PostHogMaskView>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="Morning Recording"
                placeholderTextColor={colors.muted}
                autoCorrect={false}
                returnKeyType="done"
              />
            </PostHogMaskView>

            <View style={styles.statsCard}>
              <Text style={styles.statsTitle}>Summary</Text>
              <View style={styles.statsContent}>
                <StatsSummary
                  {...stats}
                  compact
                />
              </View>
            </View>

            {hasFailed && (
              <Text style={styles.error} accessibilityRole="alert">
                Couldn’t save the recording. Your route is still here, so please try again.
              </Text>
            )}
          </View>

          <Animated.View style={[styles.actions, animatedActionsStyle]}>
            <TouchableOpacity
              style={styles.cancelButton}
              ph-label="Cancel save"
              onPress={onCancel}
              disabled={isSaving}
              accessibilityRole="button"
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveButton, isSaving && styles.saveButtonDisabled]}
              ph-label="Confirm save"
              onPress={handleSave}
              disabled={isSaving}
              accessibilityRole="button"
            >
              <Text style={styles.saveButtonText}>
                {isSaving ? 'Saving...' : 'Save Recording'}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  error: {
    marginTop: 12,
    fontSize: 14,
    color: colors.red,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
  },
  sheet: {
    width: '100%',
    maxHeight: '80%',
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  iconButton: {
    height: 36,
    width: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  headerSpacer: {
    width: 36,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    marginBottom: 8,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  statsCard: {
    marginTop: 24,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingVertical: 12,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  statsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  statsContent: {
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  cancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D1D1D6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  saveButton: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    backgroundColor: '#8FB6FF',
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.white,
  },
});

export default SaveRecordingModal;
