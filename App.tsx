import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import * as Sentry from '@sentry/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { PostHogProvider } from 'posthog-react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Screen, ScreenContainer } from 'react-native-screens';
import Toast from 'react-native-toast-message';
// Comes first, so that errors while the rest of the app loads are reported.
import { posthog, reportError, startedAt, track, trackScreen } from './src/services/telemetry';
// Starts the recorder, which has to be listening before anything is on screen.
import './src/services/recording';
import IntroSlider from './src/components/intro/IntroSlider';
import LiveMap from './src/components/LiveMap';
import LoadingScreen from './src/components/loading/LoadingScreen';
import { toastConfig } from './src/components/map';
import StaticMap from './src/components/StaticMap';
import { colors, TOP_MARGIN } from './src/theme';

// Hidden by the intro or the loading screen, whichever comes first, once it is there to be seen.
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

function TabNavigator({ onMapReady }: { onMapReady: () => void }) {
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
        tabBarActiveTintColor: colors.blue,
        tabBarInactiveTintColor: colors.slate,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopWidth: 1,
          borderTopColor: colors.line,
          paddingBottom: insets.bottom + 3,
          paddingTop: 3,
          height: 60 + insets.bottom,
          // The panels above it have a shadow of their own.
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
        },
        headerShown: false,
      })}
    >
      <Tab.Screen
        name='GPS'
        options={{ tabBarLabel: 'Live map' }}
      >
        {() => <LiveMap onReady={onMapReady} />}
      </Tab.Screen>
      <Tab.Screen
        name='Map'
        component={StaticMap}
        options={{ tabBarLabel: 'Trail map' }}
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

/** The app itself. `isCovered` keeps screen readers out of it while it is behind something else. */
function Navigation({ isCovered, onMapReady }: { isCovered: boolean; onMapReady: () => void }) {
  const navigationRef = useNavigationContainerRef<TabParams>();
  const currentRoute = useRef<string>(undefined);

  const handleRouteChange = () => {
    const route = navigationRef.getCurrentRoute()?.name;
    if (!route || route === currentRoute.current) return;
    currentRoute.current = route;
    trackScreen(SCREEN_NAMES[route] ?? route);
  };

  return (
    <View
      style={styles.root}
      accessibilityElementsHidden={isCovered}
      importantForAccessibility={isCovered ? 'no-hide-descendants' : 'auto'}
    >
      {/* On iOS the tabs take the status bar over from StatusBar, unless a screen around them has it. */}
      <ScreenContainer style={styles.root}>
        <Screen
          style={StyleSheet.absoluteFill}
          activityState={2}
          statusBarStyle={isCovered ? 'light' : 'dark'}
        >
          <NavigationContainer
            ref={navigationRef}
            onReady={handleRouteChange}
            onStateChange={handleRouteChange}
          >
            <TabNavigator onMapReady={onMapReady} />
          </NavigationContainer>
        </Screen>
      </ScreenContainer>
    </View>
  );
}

/** Shows the intro the first time, and then the map behind the loading screen. */
function Screens() {
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<'starting' | 'intro' | 'leaving-intro' | 'map'>('starting');
  const [isMapReady, setIsMapReady] = useState(false);

  useEffect(() => {
    void AsyncStorage.getItem(INTRO_SEEN_KEY)
      .then((seen) => !seen)
      .catch(() => true)
      .then((isFirstLaunch) => {
        setStage(isFirstLaunch ? 'intro' : 'map');
        if (isFirstLaunch) trackScreen('Intro');
        track('app_ready', {
          duration_ms: Math.round(performance.now() - startedAt),
          is_first_launch: isFirstLaunch,
          is_in_background: AppState.currentState === 'background',
        });
      });
  }, []);

  useEffect(() => {
    if (stage === 'intro') void SplashScreen.hideAsync();
  }, [stage]);

  if (stage === 'starting') return null;

  const handleIntroDone = () => {
    if (stage !== 'intro') return;
    track('intro_completed');
    setStage('leaving-intro');
    // If this fails, the intro is simply shown again next time.
    AsyncStorage.setItem(INTRO_SEEN_KEY, 'true').catch((error) =>
      reportError(error, { service: 'intro', operation: 'save-seen' })
    );
  };

  return (
    <View style={styles.root}>
      <StatusBar style={isMapReady ? 'dark' : 'light'} />
      {stage === 'map' ? (
        <Navigation isCovered={!isMapReady} onMapReady={() => setIsMapReady(true)} />
      ) : (
        <IntroSlider onDone={handleIntroDone} />
      )}
      {stage !== 'intro' && (
        <LoadingScreen
          isOverIntro={stage === 'leaving-intro'}
          onIntroCovered={() => setStage('map')}
          isDone={isMapReady}
        />
      )}
      <Toast config={toastConfig} topOffset={insets.top + TOP_MARGIN} />
    </View>
  );
}

function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      {/* With its first measurements given, there is something to show from the first frame. */}
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <KeyboardProvider>
          <TouchTracking>
            <Screens />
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
