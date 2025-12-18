import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';

// Storage keys
const STORAGE_KEYS = {
  RECORDINGS_LIST: '@snowtrails/recordings_list',
  RECORDING_PREFIX: '@snowtrails/recording_',
};

/**
 * Save a recording to AsyncStorage
 * @param {Object} recording - Recording object with id, name, date, coordinates, and stats
 * @returns {Promise<{success: boolean, data?: any, error?: string}>}
 */
export async function saveRecording(recording) {
  try {
    if (!recording || !recording.id) {
      throw new Error('Invalid recording: missing id');
    }

    // Get current list of recording IDs
    const listResult = await getRecordingsList();
    const recordingIds = listResult.success ? listResult.data : [];

    // Add new recording ID if not already present
    if (!recordingIds.includes(recording.id)) {
      recordingIds.push(recording.id);
    }

    // Save recording data and updated list in parallel
    await Promise.all([
      AsyncStorage.setItem(
        `${STORAGE_KEYS.RECORDING_PREFIX}${recording.id}`,
        JSON.stringify(recording)
      ),
      AsyncStorage.setItem(
        STORAGE_KEYS.RECORDINGS_LIST,
        JSON.stringify(recordingIds)
      ),
    ]);

    return { success: true, data: recording };
  } catch (error) {
    console.error('Error saving recording:', error);
    Sentry.captureException(error, {
      tags: { service: 'RecordingStorage', operation: 'saveRecording' },
    });
    return { success: false, error: error.message };
  }
}

/**
 * Get all recordings from AsyncStorage
 * @returns {Promise<{success: boolean, data?: Array, error?: string}>}
 */
export async function getAllRecordings() {
  try {
    // Get list of recording IDs
    const listResult = await getRecordingsList();
    if (!listResult.success) {
      return listResult;
    }

    const recordingIds = listResult.data;

    if (recordingIds.length === 0) {
      return { success: true, data: [] };
    }

    // Fetch all recordings in parallel
    const recordingPromises = recordingIds.map((id) => getRecording(id));
    const results = await Promise.all(recordingPromises);

    // Filter out failed fetches and extract data
    const recordings = results
      .filter((result) => result.success && result.data)
      .map((result) => result.data);

    // Sort by date (newest first)
    recordings.sort((a, b) => b.date - a.date);

    return { success: true, data: recordings };
  } catch (error) {
    console.error('Error getting all recordings:', error);
    Sentry.captureException(error, {
      tags: { service: 'RecordingStorage', operation: 'getAllRecordings' },
    });
    return { success: false, error: error.message };
  }
}

/**
 * Get a single recording by ID
 * @param {string} id - Recording ID
 * @returns {Promise<{success: boolean, data?: Object, error?: string}>}
 */
export async function getRecording(id) {
  try {
    if (!id) {
      throw new Error('Invalid recording ID');
    }

    const recordingJson = await AsyncStorage.getItem(
      `${STORAGE_KEYS.RECORDING_PREFIX}${id}`
    );

    if (!recordingJson) {
      return { success: false, error: 'Recording not found' };
    }

    const recording = JSON.parse(recordingJson);
    return { success: true, data: recording };
  } catch (error) {
    console.error('Error getting recording:', error);
    Sentry.captureException(error, {
      tags: { service: 'RecordingStorage', operation: 'getRecording' },
    });
    return { success: false, error: error.message };
  }
}

/**
 * Delete a recording by ID
 * @param {string} id - Recording ID
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export async function deleteRecording(id) {
  try {
    if (!id) {
      throw new Error('Invalid recording ID');
    }

    // Get current list of recording IDs
    const listResult = await getRecordingsList();
    if (!listResult.success) {
      return listResult;
    }

    const recordingIds = listResult.data;

    // Remove the ID from the list
    const updatedIds = recordingIds.filter((recordingId) => recordingId !== id);

    // Delete recording data and update list in parallel
    await Promise.all([
      AsyncStorage.removeItem(`${STORAGE_KEYS.RECORDING_PREFIX}${id}`),
      AsyncStorage.setItem(
        STORAGE_KEYS.RECORDINGS_LIST,
        JSON.stringify(updatedIds)
      ),
    ]);

    return { success: true };
  } catch (error) {
    console.error('Error deleting recording:', error);
    Sentry.captureException(error, {
      tags: { service: 'RecordingStorage', operation: 'deleteRecording' },
    });
    return { success: false, error: error.message };
  }
}

/**
 * Get the list of recording IDs from AsyncStorage
 * @returns {Promise<{success: boolean, data?: Array<string>, error?: string}>}
 * @private
 */
async function getRecordingsList() {
  try {
    const listJson = await AsyncStorage.getItem(STORAGE_KEYS.RECORDINGS_LIST);

    if (!listJson) {
      return { success: true, data: [] };
    }

    const recordingIds = JSON.parse(listJson);

    if (!Array.isArray(recordingIds)) {
      throw new Error('Invalid recordings list format');
    }

    return { success: true, data: recordingIds };
  } catch (error) {
    console.error('Error getting recordings list:', error);
    Sentry.captureException(error, {
      tags: { service: 'RecordingStorage', operation: 'getRecordingsList' },
    });
    return { success: false, error: error.message, data: [] };
  }
}
