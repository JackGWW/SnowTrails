import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';
import { formatElevation, formatLength } from '../../utils/formatters';
import { describeSteepness, type Trail } from '../../utils/trails';
import { BottomPanel, ElevationChart, SheetHeader, StatsRow } from '../ui';

/** Trails that rise less than this have no clear top and bottom. */
const HILL_METERS = 15;

interface Props {
  trail: Trail;
  onClose: () => void;
  onHeightChange: (height: number) => void;
}

/** The tapped trail's name, steepness, length and climb. */
export default function TrailCard({ trail, onClose, onHeightChange }: Props) {
  const { trailName, color, isDotted, steepSections, details, profile } = trail;
  const description = isDotted ? 'Marked for skiers' : describeSteepness(steepSections);
  const isHill =
    profile !== null && profile[profile.length - 1]! - profile[0]! > HILL_METERS;

  return (
    <BottomPanel onHeightChange={onHeightChange}>
      <SheetHeader title={trailName} onClose={onClose} />

      <Text style={styles.description} maxFontSizeMultiplier={1.4}>
        {description}
      </Text>

      {details && (
        <View style={styles.stats}>
          <StatsRow
            stats={[
              { label: 'Length', ...formatLength(details.length) },
              { label: 'Climb', value: formatElevation(details.climb), unit: 'm' },
              { label: 'Descent', value: formatElevation(details.descent), unit: 'm' },
            ]}
          />
        </View>
      )}
      {profile && (
        <View style={styles.chart}>
          <ElevationChart
            heights={profile}
            color={color}
            steepSections={steepSections}
            startLabel={isHill ? 'Bottom' : 'Start'}
            endLabel={isHill ? 'Top' : 'End'}
          />
        </View>
      )}
    </BottomPanel>
  );
}

const styles = StyleSheet.create({
  description: {
    marginTop: 4,
    fontSize: 15,
    color: colors.body,
  },
  stats: {
    marginTop: 16,
  },
  chart: {
    marginTop: 14,
  },
});
