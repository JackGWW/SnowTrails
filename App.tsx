import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import * as Sentry from '@sentry/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { PostHogProvider } from 'posthog-react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
// Comes first, so that errors while the rest of the app loads are reported.
import { posthog, reportError, startedAt, track, trackScreen } from './src/services/telemetry';
// Starts the recorder, which has to be listening before anything is on screen.
import './src/services/recording';
import IntroSlider from './src/components/intro/IntroSlider';
import LiveMap from './src/components/LiveMap';
import StaticMap from './src/components/StaticMap';
import { colors } from './src/theme';

// Hidden once we know whether to show the intro, so that it doesn't flash up every time.
void SplashScreen.preventAutoHideAsync();

const INTRO_SEEN_KEY = 'first_time';

type TabParams = { GPS: undefined; Map: undefined };

const Tab = createBottomTabNavigator<TabParams>();

/** Taps on buttons are captured, but not what is written on them: that can be a recording's name. */
const AUTOCAPTURE = {
  captureTouches: true,
  // Done in Navigation, because PostHog's own version misses switching tabs.
  captureScreens: false,
  propsToCapture: ['accessibilityLabel', 'testID', 'ph-label'],
};

const SCREEN_NAMES: Record<string, string> = { GPS: 'Live Map', Map: 'Trail Map' };

function TabNavigator() {
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          const icon = route.name === 'GPS' ? 'navigate' : 'map';
          return (
            <Ionicons name={focused ? icon : `${icon}-outline`} size={size} color={color} />
          );
        },
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingBottom: insets.bottom + 8,
          paddingTop: 8,
          height: 60 + insets.bottom,
          shadowColor: colors.black,
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.05,
          shadowRadius: 8,
          elevation: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          letterSpacing: 0.2,
        },
        headerShown: false,
      })}
    >
      <Tab.Screen
        name='GPS'
        component={LiveMap}
        options={{ tabBarLabel: 'Live Map' }}
      />
      <Tab.Screen
        name='Map'
        component={StaticMap}
        options={{ tabBarLabel: 'Trail Map' }}
      />
    </Tab.Navigator>
  );
}

/** Captures taps. */
function TouchTracking({ children }: { children: ReactNode }) {
  if (!posthog) return children;
  return (
    <PostHogProvider client={posthog} autocapture={AUTOCAPTURE}>
      {children}
    </PostHogProvider>
  );
}

function Navigation() {
  const navigationRef = useNavigationContainerRef<TabParams>();
  const currentRoute = useRef<string>(undefined);

  const handleRouteChange = () => {
    const route = navigationRef.getCurrentRoute()?.name;
    if (!route || route === currentRoute.current) return;
    currentRoute.current = route;
    trackScreen(SCREEN_NAMES[route] ?? route);
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={handleRouteChange}
      onStateChange={handleRouteChange}
    >
      <TabNavigator />
    </NavigationContainer>
  );
}

function App() {
  const [isIntroVisible, setIsIntroVisible] = useState<boolean | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem(INTRO_SEEN_KEY)
      .then((seen) => !seen)
      .catch(() => true)
      .then((isFirstLaunch) => {
        setIsIntroVisible(isFirstLaunch);
        if (isFirstLaunch) trackScreen('Intro');
        track('app_ready', {
          duration_ms: Math.round(performance.now() - startedAt),
          is_first_launch: isFirstLaunch,
          is_in_background: AppState.currentState === 'background',
        });
      });
  }, []);

  useEffect(() => {
    if (isIntroVisible !== null) void SplashScreen.hideAsync();
  }, [isIntroVisible]);

  if (isIntroVisible === null) return null;

  const handleIntroDone = () => {
    track('intro_completed');
    setIsIntroVisible(false);
    // If this fails, the intro is simply shown again next time.
    AsyncStorage.setItem(INTRO_SEEN_KEY, 'true').catch((error) =>
      reportError(error, { service: 'intro', operation: 'save-seen' })
    );
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <TouchTracking>
            {isIntroVisible ? <IntroSlider onDone={handleIntroDone} /> : <Navigation />}
          </TouchTracking>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});

export default Sentry.wrap(App);
