import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  Alert,
} from 'react-native';
import PropTypes from 'prop-types';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import RecordingListItem from './components/RecordingListItem';

function RecordingHistoryScreen({
  visible,
  recordings,
  onClose,
  onSelect,
  onDelete,
}) {
  const insets = useSafeAreaInsets();

  const handleDelete = (recording, animateDelete) => {
    Alert.alert(
      'Delete Recording',
      'Delete this recording? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            // Trigger slide-off animation, then delete after animation completes
            animateDelete(() => onDelete(recording.id));
          },
        },
      ]
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}
        >
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && styles.iconButtonPressed,
            ]}
            android_ripple={{ color: '#E5E5EA', borderless: true }}
          >
            <Ionicons name="close" size={24} color="#2E3A52" />
          </Pressable>
          <Text style={styles.title}>Recording History</Text>
          <View style={styles.headerSpacer} />
        </View>

        <FlatList
          data={recordings}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <RecordingListItem
              recording={item}
              onPress={() => onSelect(item)}
              onDelete={handleDelete}
            />
          )}
          contentContainerStyle={[
            styles.listContent,
            recordings.length === 0 && styles.emptyList,
            { paddingBottom: insets.bottom + 24 },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="time-outline" size={36} color="#C7C7CC" />
              <Text style={styles.emptyTitle}>No recordings yet</Text>
              <Text style={styles.emptyText}>
                Save a recording to see it here.
              </Text>
            </View>
          }
        />
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F7F7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
    backgroundColor: '#FFFFFF',
  },
  iconButton: {
    height: 36,
    width: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F2F6',
    overflow: 'hidden',
  },
  iconButtonPressed: {
    backgroundColor: '#E5E5EA',
    transform: [{ scale: 0.95 }],
  },
  headerSpacer: {
    width: 36,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '700',
    color: '#2E3A52',
  },
  listContent: {
    // Reduced horizontal padding since RecordingListItem has internal shadow padding
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: 0,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 18,
    fontWeight: '700',
    color: '#2E3A52',
  },
  emptyText: {
    marginTop: 6,
    fontSize: 14,
    color: '#8E8E93',
    textAlign: 'center',
  },
});

RecordingHistoryScreen.propTypes = {
  visible: PropTypes.bool.isRequired,
  recordings: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
    })
  ),
  onClose: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
};

RecordingHistoryScreen.defaultProps = {
  recordings: [],
};

export default RecordingHistoryScreen;
