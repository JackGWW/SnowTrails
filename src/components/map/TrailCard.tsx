import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';
import type { LatLng } from '../../types';
import { formatElevation, formatLength } from '../../utils/formatters';
import { measureLine } from '../../utils/geo';
import { getUphillCoordinates, type Trail } from '../../utils/trails';
import { BottomPanel, ElevationChart, SheetHeader, StatsRow } from '../ui';

interface Props {
  trail: Trail;
  onClose: () => void;
  onHeightChange: (height: number) => void;
  /** Shows where on the map a place on the chart is. */
  onExplore: (spot: LatLng | null) => void;
}

/** The tapped trail's name, what it is like, its length and its climb. */
export default function TrailCard({ trail, onClose, onHeightChange, onExplore }: Props) {
  const { trailName, color, description, isHill, steepSections, details, profile } = trail;
  const line = measureLine(getUphillCoordinates(trail));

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
            key={trail.id}
            heights={profile}
            color={color}
            steepSections={steepSections}
            startLabel={isHill ? 'Bottom' : 'Start'}
            endLabel={isHill ? 'Top' : 'End'}
            explore={{
              chart: 'trail',
              length: details?.length ?? line.length,
              onMove: (fraction) => onExplore(fraction === null ? null : line.getPointAt(fraction)),
            }}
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
