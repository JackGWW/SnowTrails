import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { track } from '../../services/telemetry';
import { colors } from '../../theme';

interface Slide {
  key: string;
  title?: string;
  text: string;
  image: ImageSourcePropType;
  gradient: [string, string];
  /** What the button says. Also makes the reader wait before it appears. */
  agreement?: string;
}

const SLIDES: Slide[] = [
  {
    key: 'welcome',
    title: 'Welcome to SnowTrails',
    text: 'Your digital map for exploring snowshoe trails at Alpine, Craigleith & Georgian Peaks Ski Clubs.',
    image: require('../../../assets/doubleSnowshoe.png'),
    gradient: ['#1679F3', '#0D5ACC'],
  },
  {
    key: 'disclaimer',
    text: 'Many trails shown are on private property. Trails on ski club property may only be used by club members.\n\nAlpine, Craigleith & Georgian Peaks Ski Clubs do not maintain the trails and assume no liability to users of the trails or this app, whether for trail condition, trail markings, map accuracy or any other matter whatsoever. Users of the trails and this app do so at their own risk.',
    image: require('../../../assets/disclaimer.png'),
    gradient: ['#E8734E', '#D65A3D'],
    agreement: 'I Agree',
  },
  {
    key: 'tap',
    text: 'Tap on any trail to view detailed information and plan your adventure.',
    image: require('../../../assets/touchTrail.png'),
    gradient: ['#B030DE', '#8B24B0'],
  },
];

const AGREEMENT_DELAY_MS = 3000;

/** Shown the first time the app opens. */
export default function IntroSlider({ onDone }: { onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Slide>>(null);
  const [index, setIndex] = useState(0);
  const [hasWaited, setHasWaited] = useState(false);

  const slide = SLIDES[index]!;
  const isLast = index === SLIDES.length - 1;
  const mustWait = slide.agreement !== undefined && !hasWaited;

  useEffect(() => {
    if (!mustWait) return;
    const timer = setTimeout(() => setHasWaited(true), AGREEMENT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mustWait]);

  useEffect(() => {
    track('intro_slide_viewed', { slide: slide.key });
  }, [slide.key]);

  const goNext = () => {
    if (isLast) onDone();
    else listRef.current?.scrollToOffset({ offset: (index + 1) * width });
  };

  return (
    <View style={styles.container}>
      <FlatList
        ref={listRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        // The disclaimer has to be agreed to with the button.
        scrollEnabled={!mustWait}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onScroll={({ nativeEvent }) => {
          const page = Math.round(nativeEvent.contentOffset.x / width);
          setIndex(Math.min(Math.max(page, 0), SLIDES.length - 1));
        }}
        scrollEventThrottle={16}
        renderItem={({ item }) => (
          <LinearGradient colors={item.gradient} style={[styles.slide, { width }]}>
            {item.title && <Text style={styles.title}>{item.title}</Text>}
            <Image
              source={item.image}
              style={[styles.image, { width: width * 0.65, height: height * 0.32 }]}
            />
            <Text style={styles.text}>{item.text}</Text>
          </LinearGradient>
        )}
      />
      <View style={[styles.footer, { bottom: insets.bottom + 16 }]}>
        <View style={styles.dots}>
          {SLIDES.map(({ key }, i) => (
            <View key={key} style={[styles.dot, i === index && styles.activeDot]} />
          ))}
        </View>
        {!mustWait && (
          <Pressable
            onPress={goNext}
            style={styles.button}
            accessibilityRole="button"
            ph-label="Next intro slide"
          >
            <Text style={styles.buttonText}>{slide.agreement ?? (isLast ? 'Done' : 'Next')}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  slide: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
    paddingBottom: 60,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: colors.white,
    textAlign: 'center',
    marginBottom: 16,
    letterSpacing: 0.5,
  },
  image: {
    marginTop: 20,
    marginBottom: 32,
    resizeMode: 'contain',
  },
  text: {
    color: 'rgba(255, 255, 255, 0.92)',
    textAlign: 'center',
    fontSize: 17,
    lineHeight: 26,
    marginHorizontal: 20,
    letterSpacing: 0.3,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 44,
    justifyContent: 'center',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  activeDot: {
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
  },
  button: {
    position: 'absolute',
    right: 8,
    padding: 12,
  },
  buttonText: {
    color: colors.white,
    fontSize: 18,
  },
});
