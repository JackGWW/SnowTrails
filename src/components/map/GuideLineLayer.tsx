import type { ComponentProps } from 'react';
import Mapbox from '@rnmapbox/maps';
import { colors } from '../../theme';
import { isLightColor } from '../../utils/color';
import { getTrailColor } from '../../utils/trails';
import { getLine, getLineSections, type Walk } from '../../utils/walk';
import { TRAIL_LABELS_LAYER } from './TrailsLayer';

type LineStyle = NonNullable<ComponentProps<typeof Mapbox.LineLayer>['style']>;

const ROUND: LineStyle = { lineCap: 'round', lineJoin: 'round' };
// 48 pixels wide, pointing right, which is along the line.
const IMAGES = {
  arrowWhite: require('../../../assets/trailMarkers/arrowWhite.png'),
  arrowInk: require('../../../assets/trailMarkers/arrowInk.png'),
};

interface Props {
  walk: Walk;
  /** How much of it is behind them, in metres. That part isn't drawn. */
  start?: number;
}

/** A suggested route or a way back, in the colours of its trails, with arrows along it. */
export default function GuideLineLayer({ walk, start = 0 }: Props) {
  return (
    <>
      <Mapbox.Images images={IMAGES} />
      <Mapbox.ShapeSource
        id="guide-line-source"
        shape={{
          type: 'FeatureCollection',
          features: getLineSections(walk, start).map(({ trailId, isRepeat, ...section }) => {
            const color = getTrailColor(trailId);
            return {
              type: 'Feature',
              properties: { color, isRepeat, arrow: isLightColor(color) ? 'arrowInk' : 'arrowWhite' },
              geometry: {
                type: 'LineString',
                coordinates: getLine(walk, section.start, section.end).map(
                  ({ longitude, latitude }) => [longitude, latitude]
                ),
              },
            };
          }),
        }}
      >
        <Mapbox.LineLayer
          id="guide-line-edge"
          belowLayerID={TRAIL_LABELS_LAYER}
          style={{ ...ROUND, lineColor: colors.ink, lineWidth: 12 }}
        />
        <Mapbox.LineLayer
          id="guide-line-casing"
          belowLayerID={TRAIL_LABELS_LAYER}
          style={{ ...ROUND, lineColor: colors.white, lineWidth: 10 }}
        />
        <Mapbox.LineLayer
          id="guide-line"
          belowLayerID={TRAIL_LABELS_LAYER}
          style={{ ...ROUND, lineColor: ['get', 'color'], lineWidth: 7 }}
        />
        <Mapbox.SymbolLayer
          id="guide-line-arrows"
          belowLayerID={TRAIL_LABELS_LAYER}
          filter={['!', ['get', 'isRepeat']]}
          style={{
            symbolPlacement: 'line',
            symbolSpacing: 70,
            iconImage: ['get', 'arrow'],
            iconSize: 0.23,
            iconRotationAlignment: 'map',
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
}
