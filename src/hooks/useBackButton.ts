import { useEffect, useEffectEvent } from 'react';
import { BackHandler } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

/** Has Android's back button close whatever is open on this screen, instead of leaving it. */
export function useBackButton(isActive: boolean, onBack: () => void) {
  const isFocused = useIsFocused();
  const handleBack = useEffectEvent(onBack);

  useEffect(() => {
    if (!isActive || !isFocused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => subscription.remove();
  }, [isActive, isFocused]);
}
