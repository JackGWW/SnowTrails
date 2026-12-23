import { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, SHEET_RADIUS, shadows } from '../../theme';
import { getTrail } from '../../utils/trails';
import { Button } from '../ui';

// Both pictures are drawn from the park's LiDAR heights and the trails in the app.
const welcomeImage = require('../../../assets/intro/welcome.webp');
const tapTrailImage = require('../../../assets/intro/tapTrail.webp');
const WELCOME_ASPECT = 932 / 430;
const TAP_TRAIL_ASPECT = 618 / 430;
/** How far down the welcome picture the safety page's strip of it starts. */
const STRIP_START = 0.25;

/** The trail being tapped in the picture, and where in the picture that is. */
const TAPPED_TRAIL = getTrail('alpine-express');
const TAP_POSITION = { x: 0.548, y: 0.6 };

const useFooterPadding = () => Math.max(useSafeAreaInsets().bottom + 10, 20);

export function WelcomePage({ onNext }: { onNext: () => void }) {
  const insets = useSafeAreaInsets();
  const paddingBottom = useFooterPadding();

  return (
    <View style={styles.page}>
      <Image
        source={welcomeImage}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition="top"
      />
      <View style={[styles.welcome, { paddingTop: insets.top + 10 }]}>
        <Image
          source={require('../../../assets/intro/logo.png')}
          style={styles.logo}
          contentFit="contain"
        />
        <Text style={styles.appName} accessibilityRole="header" maxFontSizeMultiplier={1.1}>
          SnowTrails
        </Text>
        <Text style={styles.tagline} maxFontSizeMultiplier={1.2}>
          Snowshoe trail maps for Alpine, Craigleith and Georgian Peaks.
        </Text>
      </View>
      <View style={[styles.footer, { paddingBottom }]}>
        <Button label="Get started" onPress={onNext} />
      </View>
    </View>
  );
}

interface SafetyPageProps {
  /** False at first, to give people time to read. */
  canAgree: boolean;
  onAgree: () => void;
}

export function SafetyPage({ canAgree, onAgree }: SafetyPageProps) {
  const { width, height } = useWindowDimensions();
  const paddingBottom = useFooterPadding();
  const imageHeight = width * WELCOME_ASPECT;

  return (
    <View style={styles.page}>
      <View style={[styles.strip, { height: height * 0.24 }]}>
        <Image
          source={welcomeImage}
          style={{ width, height: imageHeight, marginTop: -imageHeight * STRIP_START }}
        />
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.safety} bounces={false}>
        <Text style={styles.title} accessibilityRole="header">
          Before you head out
        </Text>
        <View>
          <Text style={styles.heading}>Respect private property</Text>
          <Text style={styles.body}>
            Many trails shown are on private property. Trails on ski club property may only be used
            by club members.
          </Text>
        </View>
        <View>
          <Text style={styles.heading}>Use the trails at your own risk</Text>
          <Text style={styles.body}>
            Alpine, Craigleith & Georgian Peaks Ski Clubs do not maintain the trails and assume no
            liability to users of the trails or this app, whether for trail condition, trail
            markings, map accuracy or any other matter whatsoever. Users of the trails and this app
            do so at their own risk.
          </Text>
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom }]}>
        <Button label="I agree" onPress={onAgree} disabled={!canAgree} />
      </View>
    </View>
  );
}

export function TapTrailPage({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const [areaHeight, setAreaHeight] = useState(0);
  const paddingBottom = useFooterPadding();
  // Covers the area, however tall the screen is.
  const imageHeight = Math.max(width * TAP_TRAIL_ASPECT, areaHeight);
  const imageWidth = imageHeight / TAP_TRAIL_ASPECT;
  const tapX = width / 2 + (TAP_POSITION.x - 0.5) * imageWidth;
  const tapY = TAP_POSITION.y * imageHeight;

  return (
    <View style={styles.page}>
      <View
        style={styles.picture}
        onLayout={({ nativeEvent }) => setAreaHeight(nativeEvent.layout.height)}
      >
        <Image
          source={tapTrailImage}
          style={{ width: imageWidth, height: imageHeight, marginLeft: (width - imageWidth) / 2 }}
        />
        <View style={[styles.tapRing, { left: tapX, top: tapY }]}>
          <View style={styles.tap} />
        </View>
        {TAPPED_TRAIL?.details && (
          <View style={[styles.callout, { left: tapX, bottom: areaHeight - tapY + 36 }]}>
            <View style={styles.calloutTitle}>
              <View style={[styles.swatch, { backgroundColor: TAPPED_TRAIL.color }]} />
              <Text style={styles.calloutName} maxFontSizeMultiplier={1.2}>
                {TAPPED_TRAIL.trailName}
              </Text>
            </View>
            <Text style={styles.calloutText} maxFontSizeMultiplier={1.2}>
              {TAPPED_TRAIL.details.length} m long, {TAPPED_TRAIL.details.climb} m climb
            </Text>
            <View style={styles.calloutPointer} />
          </View>
        )}
      </View>
      <View style={[styles.panel, { paddingBottom }]}>
        <Text style={styles.title} accessibilityRole="header">
          Tap a trail for details
        </Text>
        <Text style={[styles.body, styles.panelText]}>
          See its length, climb and steep parts before you commit to it.
        </Text>
        <Button label="Open the map" onPress={onDone} />
      </View>
    </View>
  );
}

const CALLOUT_WIDTH = 238;
const TAP_SIZE = 48;

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.white,
  },
  footer: {
    paddingTop: 12,
    paddingHorizontal: 20,
  },
  welcome: {
    flex: 1,
    paddingHorizontal: 28,
  },
  logo: {
    width: 34,
    height: 60,
    marginBottom: 10,
  },
  appName: {
    fontFamily: fonts.extraBold,
    fontSize: 50,
    letterSpacing: -0.5,
    color: colors.white,
  },
  tagline: {
    maxWidth: 310,
    marginTop: 4,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '500',
    color: colors.white,
  },
  strip: {
    overflow: 'hidden',
  },
  scroll: {
    flex: 1,
  },
  safety: {
    paddingTop: 26,
    paddingHorizontal: 24,
    paddingBottom: 12,
    gap: 18,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 32,
    color: colors.ink,
  },
  heading: {
    marginBottom: 4,
    fontFamily: fonts.bold,
    fontSize: 19,
    color: colors.ink,
  },
  body: {
    fontSize: 16,
    lineHeight: 23,
    color: colors.body,
  },
  picture: {
    flex: 1,
    overflow: 'hidden',
  },
  tapRing: {
    position: 'absolute',
    width: TAP_SIZE,
    height: TAP_SIZE,
    marginLeft: -TAP_SIZE / 2,
    marginTop: -TAP_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: TAP_SIZE / 2,
    backgroundColor: colors.tapRing,
  },
  tap: {
    width: 27,
    height: 27,
    borderWidth: 3,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.white,
  },
  callout: {
    position: 'absolute',
    width: CALLOUT_WIDTH,
    marginLeft: -CALLOUT_WIDTH / 2,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: colors.white,
    boxShadow: shadows.callout,
  },
  calloutTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  swatch: {
    width: 22,
    height: 6,
    borderRadius: 3,
  },
  calloutName: {
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.ink,
  },
  calloutText: {
    marginTop: 2,
    fontSize: 15,
    color: colors.slate,
  },
  calloutPointer: {
    position: 'absolute',
    bottom: -7,
    left: CALLOUT_WIDTH / 2 - 8,
    width: 16,
    height: 16,
    transform: [{ rotate: '45deg' }],
    backgroundColor: colors.white,
  },
  panel: {
    marginTop: -SHEET_RADIUS,
    paddingTop: 26,
    paddingHorizontal: 20,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    backgroundColor: colors.white,
  },
  panelText: {
    marginTop: 6,
    marginBottom: 24,
  },
});
