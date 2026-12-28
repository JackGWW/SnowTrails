import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { PostHogMaskView } from 'posthog-react-native';
import { colors } from '../../theme';
import type { LatLng, RecordingStats } from '../../types';
import { Button, RouteThumbnail, SheetHeader, SheetModal, StatsRow } from '../ui';
import DeleteLink from './DeleteLink';
import { toStats } from './recordingStats';

interface Props {
  visible: boolean;
  defaultName: string;
  stats: RecordingStats;
  route: LatLng[];
  onSave: (name: string) => void;
  onDelete: () => void;
  onCancel: () => void;
  isSaving: boolean;
  hasFailed: boolean;
}

export default function SaveRecordingModal({
  visible,
  defaultName,
  stats,
  route,
  onSave,
  onDelete,
  onCancel,
  isSaving,
  hasFailed,
}: Props) {
  const [name, setName] = useState(defaultName);

  return (
    <SheetModal visible={visible} onClose={onCancel}>
      <SheetHeader title="Save recording" onClose={onCancel} />

      <Text style={styles.label}>Name</Text>
      {/* Hides what is typed from session replay. */}
      <PostHogMaskView>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder={defaultName}
          placeholderTextColor={colors.faint}
          accessibilityLabel="Recording name"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="done"
        />
      </PostHogMaskView>

      <View style={styles.summary}>
        <RouteThumbnail route={route} size={72} />
        <View style={styles.stats}>
          <StatsRow stats={toStats(stats)} size="small" />
        </View>
      </View>

      {hasFailed && (
        <Text style={styles.error} accessibilityRole="alert">
          Couldn’t save the recording. Your route is still here, so please try again.
        </Text>
      )}

      <Button
        label={isSaving ? 'Saving' : 'Save recording'}
        onPress={() => onSave(name.trim() || defaultName)}
        disabled={isSaving}
      />
      {!isSaving && <DeleteLink onPress={onDelete} />}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  label: {
    marginTop: 14,
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  input: {
    height: 52,
    marginTop: 6,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: 12,
    fontSize: 17,
    color: colors.ink,
  },
  summary: {
    marginVertical: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  stats: {
    flex: 1,
  },
  error: {
    marginBottom: 14,
    fontSize: 15,
    color: colors.red,
  },
});
