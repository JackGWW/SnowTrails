import { useEffect } from 'react';
import { AppState } from 'react-native';
import { uploadPending } from '../services/RecordingUploadService';

/**
 * Uploads what couldn't be uploaded before, each time the user comes back to the app. By then they
 * may have left the trails and have a signal. It waits for the map, which has enough to do.
 */
export function usePendingUploads(isMapUncovered: boolean) {
  useEffect(() => {
    if (!isMapUncovered) return;
    void uploadPending();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void uploadPending();
    });
    return () => subscription.remove();
  }, [isMapUncovered]);
}
