import type { ComponentProps } from 'react';
import { PixelRatio, Platform } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import trailLabelsJson from '../../../data/json/trail_labels.json';
import { colors } from '../../theme';
import { allTrails, getNearestTrail, type Trail } from '../../utils/trails';

type ShapeSourceProps = ComponentProps<typeof Mapbox.ShapeSource>;
type LineStyle = NonNullable<ComponentProps<typeof Mapbox.LineLayer>['style']>;

const trailLabels = trailLabelsJson as GeoJSON.FeatureCollection;

/** The line to follow is drawn just below this layer, so that trail names stay readable. */
export const TRAIL_LABELS_LAYER = 'trail-labels-layer';
/**
 * Draws nothing. Recorded routes go below it, and the line to follow above it. Otherwise the order
 * would depend on which was added last, and a way back over their own track could be covered by it.
 */
export const ABOVE_RECORDED_LAYER = 'above-recorded-layer';

/** Generous, because people tap with gloves on. The nearest trail in it is chosen. */
const HITBOX_POINTS = 36;
// Mapbox takes this in points on iOS but in physical pixels on Android.
const HITBOX_SIZE =
  Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(HITBOX_POINTS) : HITBOX_POINTS;
const HITBOX = { width: HITBOX_SIZE, height: HITBOX_SIZE };

const IS_DOTTED: ComponentProps<typeof Mapbox.LineLayer>['filter'] = [
  '==',
  ['get', 'isDotted'],
  true,
];
const IS_SOLID: typeof IS_DOTTED = ['!=', ['get', 'isDotted'], true];

const widthByZoom = (scale: number): LineStyle['lineWidth'] => [
  'interpolate',
  ['linear'],
  ['zoom'],
  13, 2.2 * scale,
  14, 2.8 * scale,
  16, 4.2 * scale,
  18, 6 * scale,
];

const ROUND: LineStyle = { lineCap: 'round', lineJoin: 'round' };

interface Props {
  selectedId: string | null;
  /** Fades the trails so that something drawn over them stands out. */
  isDimmed: boolean;
  onSelect: (trail: Trail) => void;
}

/** Draws every trail and its name. Tapping a trail selects it. */
export default function TrailsLayer({ selectedId, isDimmed, onSelect }: Props) {
  const isFaded = isDimmed || selectedId !== null;
  const isSelected: typeof IS_DOTTED = ['==', ['get', 'id'], selectedId ?? ''];

  const handlePress: ShapeSourceProps['onPress'] = ({ features, coordinates }) => {
    const ids = features.flatMap(({ properties }) => (properties ? [String(properties.id)] : []));
    const trail = getNearestTrail(ids, coordinates);
    if (trail) onSelect(trail);
  };

  return (
    <>
      <Mapbox.ShapeSource
        id="all-trails-source"
        shape={allTrails}
        onPress={handlePress}
        hitbox={HITBOX}
      >
        <Mapbox.LineLayer
          id="trails-casing-layer"
          filter={IS_SOLID}
          style={{
            ...ROUND,
            lineColor: colors.white,
            lineWidth: widthByZoom(1.8),
            lineOpacity: isFaded ? 0.6 : 0.95,
          }}
        />
        <Mapbox.LineLayer
          id="trails-solid-layer"
          filter={IS_SOLID}
          style={{
            ...ROUND,
            lineColor: ['get', 'color'],
            lineWidth: widthByZoom(1),
            lineOpacity: isFaded ? 0.45 : 1,
          }}
        />
        {/* Cross-country ski trails */}
        <Mapbox.LineLayer
          id="trails-dotted-layer"
          filter={IS_DOTTED}
          style={{
            lineColor: ['get', 'color'],
            lineWidth: widthByZoom(0.8),
            lineOpacity: isFaded ? 0.45 : 1,
            lineDasharray: [2, 2],
          }}
        />
        <Mapbox.LineLayer
          id="trails-selected-casing-layer"
          filter={isSelected}
          style={{ ...ROUND, lineColor: colors.white, lineWidth: 14 }}
        />
        <Mapbox.LineLayer
          id="trails-selected-layer"
          filter={isSelected}
          style={{ ...ROUND, lineColor: ['get', 'color'], lineWidth: 9 }}
        />
      </Mapbox.ShapeSource>

      <Mapbox.ShapeSource id="trail-labels-source" shape={trailLabels}>
        <Mapbox.LineLayer id={ABOVE_RECORDED_LAYER} style={{ visibility: 'none' }} />
        <Mapbox.SymbolLayer
          id={TRAIL_LABELS_LAYER}
          minZoomLevel={14.4}
          // The card names the selected trail, and its steep sections are marked where the name goes.
          filter={['!=', ['get', 'id'], selectedId ?? '']}
          style={{
            symbolPlacement: 'line',
            symbolSpacing: 420,
            textField: ['get', 'trailName'],
            textFont: ['DIN Pro Medium', 'Arial Unicode MS Regular'],
            textSize: 13,
            textOffset: [0, 1.15],
            textMaxAngle: 25,
            textPadding: 6,
            textColor: colors.ink,
            textHaloColor: colors.white,
            textHaloWidth: 1.8,
            textOpacity: isFaded ? 0.55 : 1,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
}
