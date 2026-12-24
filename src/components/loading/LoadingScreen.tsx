import { useEffect, useEffectEvent, useState } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import Animated, {
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, TAB_BAR_HEIGHT } from '../../theme';
import ContourLayers, { OPENING_MS, PULSE_MS, SPREAD_MS } from './ContourLayers';

/** The same as the splash screen's in app.json, so that one turns into the other. */
const LOGO_SIZE = 180;
/** In case the logo never reports that it is ready, which would leave the splash screen up. */
const LOGO_TIMEOUT_MS = 1000;
const FADE_IN_MS = 220;
const SPLASH_OUT_MS = 280;
/** The snowshoes shrink into the middle of the map, where the user's own position is. */
const LOGO_OUT_MS = 380;
const LOGO_END_SCALE = 0.1;

const linear = (duration: number) => ({ duration, easing: Easing.linear });

interface Props {
  /** Fades in over the intro, instead of taking over from the splash screen. */
  isOverIntro: boolean;
  /** The intro can no longer be seen, so the map can take its place without anyone noticing. */
  onIntroCovered: () => void;
  /** Whether the map can be shown. The loading screen then opens up. */
  isDone: boolean;
  /** Nothing can be seen of the loading screen any more, so it has to be taken away. */
  onGone: () => void;
}

/** Continues from the splash screen, and covers the app until the map has loaded. */
export default function LoadingScreen({ isOverIntro, onIntroCovered, isDone, onGone }: Props) {
  const isStill = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState(() => Dimensions.get('screen'));
  const [isLogoReady, setIsLogoReady] = useState(false);

  const fadeIn = useSharedValue(isOverIntro ? 0 : 1);
  const splash = useSharedValue(1);
  const spread = useSharedValue(0);
  const pulse = useSharedValue(0);
  const opening = useSharedValue(0);

  // A phone can be unfolded in the meantime, or a tablet turned.
  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', () =>
      setScreen(Dimensions.get('screen'))
    );
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setIsLogoReady(true), LOGO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isLogoReady) return;
    // It looks the same as the first frame here, so a fade would only hide the start.
    SplashScreen.setOptions({ duration: 0, fade: false });
    void SplashScreen.hideAsync();
  }, [isLogoReady]);

  const handleIntroCovered = useEffectEvent(onIntroCovered);
  useEffect(() => {
    if (!isLogoReady || !isOverIntro) return;
    fadeIn.set(withTiming(1, { duration: FADE_IN_MS, reduceMotion: ReduceMotion.Never }));
    const timer = setTimeout(handleIntroCovered, FADE_IN_MS);
    return () => clearTimeout(timer);
  }, [isLogoReady, isOverIntro, fadeIn]);

  // Starting the map holds up the screen for a moment, so nothing moves until it is on its way.
  const hasStarted = isLogoReady && !isOverIntro;
  useEffect(() => {
    if (!hasStarted) return;
    splash.set(withTiming(0, { duration: SPLASH_OUT_MS, reduceMotion: ReduceMotion.Never }));
    if (isStill) {
      spread.set(SPREAD_MS);
      return;
    }
    spread.set(withTiming(SPREAD_MS, linear(SPREAD_MS)));
    pulse.set(withDelay(SPREAD_MS / 2, withRepeat(withTiming(PULSE_MS, linear(PULSE_MS)), -1)));
  }, [hasStarted, isStill, splash, spread, pulse]);

  const handleGone = useEffectEvent(onGone);
  useEffect(() => {
    if (!isDone || !hasStarted) return;
    opening.set(
      withTiming(OPENING_MS, { ...linear(OPENING_MS), reduceMotion: ReduceMotion.Never })
    );
    const timer = setTimeout(handleGone, OPENING_MS);
    return () => clearTimeout(timer);
  }, [isDone, hasStarted, opening]);

  const containerStyle = useAnimatedStyle(() => ({ opacity: fadeIn.get() }));
  const splashStyle = useAnimatedStyle(() => ({ opacity: splash.get() }));
  // The map ends at the tab bar, so its middle is higher than the screen's.
  const mapOffset = -(TAB_BAR_HEIGHT + insets.bottom) / 2;
  const logoStyle = useAnimatedStyle(() => {
    const progress = Math.min(1, opening.get() / LOGO_OUT_MS);
    if (isStill) return { opacity: 1 - progress };
    const shrunk = Easing.in(Easing.quad)(progress);
    return {
      opacity: interpolate(progress, [0.75, 1], [1, 0], 'clamp'),
      transform: [
        { translateY: shrunk * mapOffset },
        { scale: interpolate(shrunk, [0, 1], [1, LOGO_END_SCALE]) },
      ],
    };
  });

  return (
    <Animated.View
      style={[styles.container, containerStyle]}
      pointerEvents={isDone ? 'none' : 'auto'}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading map"
      accessibilityViewIsModal={!isDone}
      testID="loading-screen"
    >
      <View style={styles.middle}>
        <ContourLayers screen={screen} clocks={{ spread, pulse, opening }} isStill={isStill} />
      </View>
      {/* The first frame is the same as the splash screen. Then its background gives way to the hill,
          around the logo. */}
      <Animated.View style={[styles.splash, splashStyle]} />
      <Animated.View style={[styles.logoArea, logoStyle]}>
        <Image
          source={require('../../../assets/splashLogo.png')}
          style={styles.logo}
          contentFit="contain"
          testID="loading-logo"
          onLoad={() => setIsLogoReady(true)}
          onError={() => setIsLogoReady(true)}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  middle: {
    position: 'absolute',
    left: '50%',
    top: '50%',
  },
  splash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.splash,
  },
  logoArea: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },
});
