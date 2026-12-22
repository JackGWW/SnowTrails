import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Amplitude from '@amplitude/analytics-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import * as Sentry from '@sentry/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
// Starts the recorder, which has to be listening before anything is on screen.
import './src/services/recording';
import IntroSlider from './src/components/intro/IntroSlider';
import LiveMap from './src/components/LiveMap';
import StaticMap from './src/components/StaticMap';
import { colors } from './src/theme';

Sentry.init({
  dsn: 'https://b8aeee3910554706876c9c506e83b871@o513818.ingest.sentry.io/5616317',
});

Amplitude.init('1d4737f626618248997180e48f0bfd02', undefined, { disableCookies: true });
Amplitude.track('App Started');

// Hidden once we know whether to show the intro, so that it doesn't flash up every time.
void SplashScreen.preventAutoHideAsync();

const INTRO_SEEN_KEY = 'first_time';

const Tab = createBottomTabNavigator<{ GPS: undefined; Map: undefined }>();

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

function App() {
  const [isIntroVisible, setIsIntroVisible] = useState<boolean | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(INTRO_SEEN_KEY)
      .then((seen) => setIsIntroVisible(!seen))
      .catch(() => setIsIntroVisible(true));
  }, []);

  useEffect(() => {
    if (isIntroVisible !== null) void SplashScreen.hideAsync();
  }, [isIntroVisible]);

  if (isIntroVisible === null) return null;

  const handleIntroDone = () => {
    setIsIntroVisible(false);
    // If this fails, the intro is simply shown again next time.
    AsyncStorage.setItem(INTRO_SEEN_KEY, 'true').catch(Sentry.captureException);
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <KeyboardProvider>
          {isIntroVisible ? (
            <IntroSlider onDone={handleIntroDone} />
          ) : (
            <NavigationContainer>
              <TabNavigator />
            </NavigationContainer>
          )}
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
