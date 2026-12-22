import type { ComponentProps } from 'react';
import Mapbox from '@rnmapbox/maps';
import { useRecording } from '../../hooks/useRecording';
import { colors } from '../../theme';
import type { LatLng } from '../../types';

type LineStyle = ComponentProps<typeof Mapbox.LineLayer>['style'];

const solidStyle: LineStyle = {
  lineColor: colors.route,
  lineWidth: 4,
  lineCap: 'round',
  lineJoin: 'round',
};

const dashedStyle: LineStyle = {
  lineColor: colors.overlay,
  lineWidth: 3,
  lineOpacity: 0.85,
  lineCap: 'round',
  lineJoin: 'round',
  lineDasharray: [6, 4],
};

interface RouteLayerProps {
  id: string;
  coordinates: LatLng[];
  style: LineStyle;
}

function RouteLayer({ id, coordinates, style }: RouteLayerProps) {
  if (coordinates.length < 2) return null;

  return (
    <Mapbox.ShapeSource
      id={`${id}-source`}
      shape={{
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: coordinates.map((c) => [c.longitude, c.latitude]),
        },
      }}
    >
      <Mapbox.LineLayer id={`${id}-line`} style={style} />
    </Mapbox.ShapeSource>
  );
}

/** The route being recorded, drawn all the way to where the user is now. */
export function LiveRouteLayer() {
  const { session, coordinates, currentPosition } = useRecording();
  const isAhead =
    session?.status === 'recording' && currentPosition !== null && coordinates.length > 0;

  return (
    <RouteLayer
      id="recorded-route"
      coordinates={isAhead ? [...coordinates, currentPosition] : coordinates}
      style={solidStyle}
    />
  );
}

/** A past route kept on the map for comparison. */
export function OverlayRouteLayer({ coordinates }: { coordinates: LatLng[] }) {
  return <RouteLayer id="overlay-route" coordinates={coordinates} style={dashedStyle} />;
}

/** The past route open in the history sheet. */
export function HistoryRouteLayer({ coordinates }: { coordinates: LatLng[] }) {
  return <RouteLayer id="history-detail" coordinates={coordinates} style={solidStyle} />;
}
