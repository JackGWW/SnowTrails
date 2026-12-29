import { useEffect, useState } from 'react';
import type { RecordedHikeEnd } from '../services/Recorder';
import { recorder } from '../services/recording';

const CHECK_EVERY_MS = 2000;

/** When the hike ended, if the recording was left on after it. See `Recorder.getHikeEnd`. */
export function useHikeEnd(): RecordedHikeEnd | null {
  const [end, setEnd] = useState(() => recorder.getHikeEnd());

  // Lying still long enough is only a matter of time, so nothing else would announce it.
  useEffect(() => {
    const check = () =>
      setEnd((previous) => {
        const next = recorder.getHikeEnd();
        const isSame = previous?.time === next?.time && previous?.reason === next?.reason;
        return isSame ? previous : next;
      });
    const interval = setInterval(check, CHECK_EVERY_MS);
    const unsubscribe = recorder.subscribe(check);
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, []);

  return end;
}
