import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getMetersLeft, type Destination, type Line } from '../../services/RouteGuide';
import { colors, fonts } from '../../theme';
import { getWalkingName } from '../../utils/trailNetwork';
import { getPartAt, getSecondsLeft } from '../../utils/walk';
import {
  describeSteepness,
  formatKilometers,
  formatWalkingDistance,
  formatWalkingTime,
} from '../../utils/walkText';
import { BottomPanel, IconButton } from '../ui';

const PADDING = 20;

interface Props {
  line: Extract<Line, { kind: 'back' }>;
  onPick: (to: Destination, isGentle: boolean) => void;
  onClose: () => void;
  onHeightChange: (height: number) => void;
}

/** How long the way back is, and where else it could go. */
export default function WayBackPanel({ line, onPick, onClose, onHeightChange }: Props) {
  const { walk, progress, to, isGentle, ways, options, isAway } = line;
  const timeLeft = formatWalkingTime(getSecondsLeft(walk, progress.distance));
  const steepness = describeSteepness(walk, progress.distance).toLowerCase();

  return (
    <BottomPanel onHeightChange={onHeightChange}>
      <View style={styles.header}>
        <View style={styles.summary} accessible>
          <Text style={styles.text}>Back to {to.name}</Text>
          <Text style={styles.time} maxFontSizeMultiplier={1.2}>
            {timeLeft}
          </Text>
          <Text style={styles.text}>
            {formatKilometers(getMetersLeft(line))} · {steepness}
          </Text>
        </View>
        <IconButton icon="close" label="Close" onPress={onClose} />
      </View>
      {isAway && (
        <Text style={[styles.text, styles.offTrails]}>
          First it’s {formatWalkingDistance(progress.offset)} straight to{' '}
          {getWalkingName(getPartAt(walk, progress.nearest).trailId)}. That’s not a path, so check
          what’s in between.
        </Text>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.options}
        contentContainerStyle={styles.optionList}
      >
        {options.map(({ destination, seconds }) => {
          const isSelected = destination.id === to.id;
          const name = destination.id === 'start' ? 'Your start' : destination.name;
          const time = isSelected ? timeLeft : formatWalkingTime(seconds);
          return (
            <Pressable
              key={destination.id}
              onPress={() => !isSelected && onPick(destination, false)}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${time}`}
              accessibilityState={{ selected: isSelected }}
              ph-label={`Way back to ${name}`}
              style={({ pressed }) => [
                styles.option,
                pressed && styles.pressed,
                isSelected && styles.selected,
              ]}
            >
              <Text
                style={[styles.optionText, isSelected && styles.selectedText]}
                maxFontSizeMultiplier={1.3}
              >
                <Text style={styles.optionName}>{name}</Text> {time}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {ways.gentler && (
        <Pressable
          onPress={() => onPick(to, !isGentle)}
          accessibilityRole="button"
          ph-label={isGentle ? 'Quickest way' : 'Gentler way'}
          style={styles.swap}
        >
          <Text style={styles.swapText}>
            {isGentle
              ? `Quickest way, ${formatWalkingTime(ways.quickest.seconds)}`
              : `Gentler way, ${formatWalkingTime(ways.gentler.seconds)}`}
          </Text>
        </Pressable>
      )}
    </BottomPanel>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    gap: 12,
  },
  summary: {
    flex: 1,
  },
  text: {
    fontSize: 16,
    color: colors.body,
  },
  time: {
    fontFamily: fonts.bold,
    fontSize: 32,
    color: colors.ink,
  },
  offTrails: {
    marginTop: 8,
  },
  options: {
    marginTop: 14,
    marginHorizontal: -PADDING,
  },
  optionList: {
    paddingHorizontal: PADDING,
    gap: 8,
  },
  option: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    justifyContent: 'center',
    backgroundColor: colors.frost,
  },
  pressed: {
    backgroundColor: colors.frostPressed,
  },
  selected: {
    backgroundColor: colors.ink,
  },
  optionText: {
    fontSize: 15,
    color: colors.ink,
  },
  optionName: {
    fontWeight: '600',
  },
  selectedText: {
    color: colors.white,
  },
  swap: {
    minHeight: 44,
    marginTop: 4,
    marginBottom: -8,
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  swapText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.blue,
  },
});
