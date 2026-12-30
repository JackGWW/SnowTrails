import type { ComponentProps } from 'react';
import Mapbox from '@rnmapbox/maps';
import { useHikeEnd } from '../../hooks/useHikeEnd';
import { useRecording } from '../../hooks/useRecording';
import { colors } from '../../theme';
import type { LatLng, TimedPosition } from '../../types';
import { splitAtGaps } from '../../utils/routeShape';
import { ABOVE_RECORDED_LAYER } from './TrailsLayer';

type LineStyle = NonNullable<ComponentProps<typeof Mapbox.LineLayer>['style']>;

const solidStyle: LineStyle = { lineWidth: 6.5 };
const dashedStyle: LineStyle = { lineWidth: 4, lineCap: 'butt', lineDasharray: [2.5, 1.5] };

/** Dots, so that a guess doesn't look like a route. */
const gapStyle: LineStyle = {
  lineColor: colors.blue,
  lineWidth: 3.5,
  lineCap: 'round',
  lineDasharray: [0, 2.5],
  lineOpacity: 0.7,
};

const toFeature = (points: LatLng[], isGap: boolean): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { isGap },
  geometry: {
    type: 'LineString',
    coordinates: points.map((p) => [p.longitude, p.latitude]),
  },
});

interface RouteLayerProps {
  id: string;
  coordinates: TimedPosition[];
  style: LineStyle;
}

/** Wider than the trails, so that the user's own route stands out. */
function RouteLayer({ id, coordinates, style }: RouteLayerProps) {
  if (coordinates.length < 2) return null;
  const { recorded, gaps } = splitAtGaps(coordinates);

  return (
    <Mapbox.ShapeSource
      id={`${id}-source`}
      shape={{
        type: 'FeatureCollection',
        features: [
          // A lone point has no line of its own: the dots on either side meet there.
          ...recorded
            .filter((points) => points.length > 1)
            .map((points) => toFeature(points, false)),
          ...gaps.map((ends) => toFeature(ends, true)),
        ],
      }}
    >
      <Mapbox.LineLayer
        id={`${id}-gaps`}
        belowLayerID={ABOVE_RECORDED_LAYER}
        filter={['get', 'isGap']}
        style={gapStyle}
      />
      <Mapbox.LineLayer
        id={`${id}-casing`}
        belowLayerID={ABOVE_RECORDED_LAYER}
        filter={['!', ['get', 'isGap']]}
        style={{ lineColor: colors.white, lineWidth: 11, lineCap: 'round', lineJoin: 'round' }}
      />
      <Mapbox.LineLayer
        id={`${id}-line`}
        belowLayerID={ABOVE_RECORDED_LAYER}
        filter={['!', ['get', 'isGap']]}
        style={{ lineColor: colors.blue, lineCap: 'round', lineJoin: 'round', ...style }}
      />
    </Mapbox.ShapeSource>
  );
}

/** The route being recorded, up to where the user is now or where the hike ended. */
export function LiveRouteLayer() {
  const { session, coordinates, currentPosition } = useRecording();
  const hikeEnd = useHikeEnd();
  const route = hikeEnd
    ? coordinates.filter(({ timestamp }) => timestamp <= hikeEnd.time)
    : coordinates;
  const isAhead =
    !hikeEnd &&
    session?.status === 'recording' &&
    currentPosition !== null &&
    coordinates.length > 0;

  return (
    <RouteLayer
      id="recorded-route"
      coordinates={isAhead ? [...route, currentPosition] : route}
      style={solidStyle}
    />
  );
}

/** A past route kept on the map for comparison. */
export function OverlayRouteLayer({ coordinates }: { coordinates: TimedPosition[] }) {
  return <RouteLayer id="overlay-route" coordinates={coordinates} style={dashedStyle} />;
}

/** The past route open in the history sheet. */
export function HistoryRouteLayer({ coordinates }: { coordinates: TimedPosition[] }) {
  return <RouteLayer id="history-detail" coordinates={coordinates} style={solidStyle} />;
}
