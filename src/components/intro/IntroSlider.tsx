import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { track } from '../../services/telemetry';
import { colors } from '../../theme';
import { SafetyPage, TapTrailPage, WelcomePage } from './IntroPages';

// These are also the names in analytics.
const PAGES = ['welcome', 'disclaimer', 'tap'] as const;
const SAFETY_INDEX = PAGES.indexOf('disclaimer');
/** Gives people time to read the safety page before they can agree to it. */
const AGREEMENT_DELAY_MS = 3000;

/** Shown the first time the app opens. */
export default function IntroSlider({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const listRef = useRef<FlatList<(typeof PAGES)[number]>>(null);
  const [index, setIndex] = useState(0);
  const [hasWaited, setHasWaited] = useState(false);
  const mustWait = index === SAFETY_INDEX && !hasWaited;

  useEffect(() => {
    if (!mustWait) return;
    const timer = setTimeout(() => setHasWaited(true), AGREEMENT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mustWait]);

  const slide = PAGES[index];
  useEffect(() => {
    if (slide) track('intro_slide_viewed', { slide });
  }, [slide]);

  const goTo = (page: number) => listRef.current?.scrollToOffset({ offset: page * width });

  return (
    <View style={styles.container}>
      <FlatList
        testID="intro-pages"
        ref={listRef}
        data={PAGES}
        extraData={hasWaited}
        keyExtractor={(page) => page}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        // The safety page has to be agreed to with the button.
        scrollEnabled={!mustWait}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onScroll={({ nativeEvent }) => {
          const { x } = nativeEvent.contentOffset;
          const page = Math.round(x / width);
          // Only once it has settled: locking the scroll during a swipe would leave it halfway.
          if (Math.abs(x - page * width) < 1) setIndex(page);
        }}
        scrollEventThrottle={16}
        renderItem={({ item }) => (
          <View style={{ width }}>
            {item === 'welcome' && <WelcomePage onNext={() => goTo(1)} />}
            {item === 'disclaimer' && <SafetyPage canAgree={hasWaited} onAgree={() => goTo(2)} />}
            {item === 'tap' && <TapTrailPage onDone={onDone} />}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
});
