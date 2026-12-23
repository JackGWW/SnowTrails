import { useEffect, useState } from 'react';
import { getRecordingStore, reportRecordingError } from '../services/recording';
import type { LatLng } from '../types';

/** A saved recording's route in few enough points to draw as a thumbnail. Empty until loaded. */
export function useRoutePreview(id: string): LatLng[] {
  const [route, setRoute] = useState<LatLng[]>([]);

  useEffect(() => {
    let isCurrent = true;
    getRecordingStore()
      .then((store) => store.getRoutePreview(id))
      .then((preview) => {
        if (isCurrent) setRoute(preview);
      })
      // The row is still useful without its picture.
      .catch((error) => reportRecordingError(error, 'preview'));
    return () => {
      isCurrent = false;
    };
  }, [id]);

  return route;
}
