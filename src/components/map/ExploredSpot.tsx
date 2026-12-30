import { useImperativeHandle, useState, type Ref } from 'react';
import Mapbox from '@rnmapbox/maps';
import type { LatLng } from '../../types';

// 72 pixels wide. A circle layer won't do, because the steep marks would show through it.
const spotImage = require('../../../assets/trailMarkers/spot.png');

export interface ExploredSpotHandle {
  /** Null takes it off the map. */
  show: (spot: LatLng | null) => void;
}

/**
 * Where on the map the place is that someone drags to on an elevation chart. It keeps that itself,
 * because it changes with every move of the finger, and the rest of the map doesn't.
 */
export default function ExploredSpot({ ref }: { ref: Ref<ExploredSpotHandle> }) {
  const [spot, setSpot] = useState<LatLng | null>(null);
  useImperativeHandle(ref, () => ({ show: setSpot }));
  if (!spot) return null;

  return (
    <>
      <Mapbox.Images images={{ spot: spotImage }} />
      <Mapbox.ShapeSource
        id="explored-spot-source"
        shape={{ type: 'Point', coordinates: [spot.longitude, spot.latitude] }}
      >
        <Mapbox.SymbolLayer
          id="explored-spot"
          style={{
            iconImage: 'spot',
            iconSize: 0.34,
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
}
