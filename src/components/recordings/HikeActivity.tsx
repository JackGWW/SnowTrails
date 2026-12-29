import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  activityBackgroundTint,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  padding,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';
import type { HikeCard } from '../../services/RecordingCard';

export interface HikeActivityProps extends HikeCard {
  colors: Record<'background' | 'text' | 'label' | 'recording', string>;
}

/**
 * The hike on the iPhone's lock screen and in the Dynamic Island. Only import it on iOS.
 *
 * iOS draws this outside the app, from the text of the function. So it can only use what is declared
 * inside it, its props, and what `@expo/ui/swift-ui` exports.
 */
function HikeActivity(card: HikeActivityProps, { isStale }: LiveActivityEnvironment) {
  'widget';
  const { colors, distance, climb } = card;
  // Without news from the app for this long, it isn't recording any more.
  const isRecording = card.isRecording && !isStale;
  const status = isStale && card.isRecording ? 'Interrupted' : card.status;
  const statusColor = isRecording ? colors.recording : colors.label;

  const figure = (size: number) => [
    font({ size, weight: 'bold', design: 'rounded' }),
    monospacedDigit(),
    foregroundStyle(colors.text),
    lineLimit(1),
    minimumScaleFactor(0.6),
  ];

  const time = (size: number) =>
    isRecording ? (
      <Text date={new Date(card.countsFrom)} dateStyle="timer" modifiers={figure(size)} />
    ) : (
      <Text modifiers={figure(size)}>{card.time}</Text>
    );

  const measure = (value: string, unit: string, size: number) => (
    <HStack alignment="firstTextBaseline" spacing={1}>
      <Text modifiers={figure(size)}>{value}</Text>
      <Text modifiers={figure(size * 0.55)}>{unit}</Text>
    </HStack>
  );

  const stat = (label: string, value: React.ReactNode) => (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' }), accessibilityElement('combine')]}
    >
      {value}
      <Text modifiers={[font({ size: 14 }), foregroundStyle(colors.label), lineLimit(1)]}>
        {label}
      </Text>
    </VStack>
  );

  const stats = (
    <HStack spacing={12}>
      {/* Any larger, and hours, minutes and seconds don't fit side by side. */}
      {stat('Distance', measure(distance, 'km', 26))}
      {stat('Time', time(26))}
      {stat('Climb', measure(climb, 'm', 26))}
    </HStack>
  );

  const appName = (
    <HStack spacing={6}>
      <Image systemName="figure.hiking" size={15} color={colors.text} />
      <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(colors.text)]}>
        SnowTrails
      </Text>
    </HStack>
  );

  const statusLabel = (
    <HStack spacing={6}>
      <Image
        systemName={isRecording ? 'circle.fill' : 'pause.fill'}
        size={isRecording ? 9 : 11}
        color={statusColor}
      />
      <Text
        modifiers={[
          font({ size: 14, weight: 'semibold' }),
          foregroundStyle(isRecording ? colors.text : colors.label),
          lineLimit(1),
          // There is less room next to the camera.
          minimumScaleFactor(0.7),
        ]}
      >
        {status}
      </Text>
    </HStack>
  );

  const symbol = (
    <Image systemName={isRecording ? 'figure.hiking' : 'pause.fill'} size={15} color={statusColor} />
  );

  return {
    banner: (
      <VStack
        alignment="leading"
        spacing={10}
        modifiers={[
          padding({ horizontal: 18, vertical: 16 }),
          activityBackgroundTint(colors.background),
        ]}
      >
        <HStack>
          {appName}
          <Spacer />
          {statusLabel}
        </HStack>
        {stats}
      </VStack>
    ),
    // On an Apple Watch and in CarPlay.
    bannerSmall: (
      <VStack
        alignment="leading"
        spacing={2}
        modifiers={[padding({ all: 10 }), activityBackgroundTint(colors.background)]}
      >
        {statusLabel}
        <HStack spacing={10}>
          {measure(distance, 'km', 24)}
          {time(24)}
        </HStack>
      </VStack>
    ),
    compactLeading: symbol,
    compactTrailing: measure(distance, 'km', 15),
    minimal: symbol,
    expandedLeading: <HStack modifiers={[padding({ leading: 6 })]}>{appName}</HStack>,
    expandedTrailing: <HStack modifiers={[padding({ trailing: 6 })]}>{statusLabel}</HStack>,
    expandedBottom: (
      <HStack modifiers={[padding({ horizontal: 6, top: 8 })]}>{stats}</HStack>
    ),
  };
}

/** iOS finds the cards that are already showing by this name, so it has to stay the same. */
export default createLiveActivity<HikeActivityProps>('HikeActivity', HikeActivity);
