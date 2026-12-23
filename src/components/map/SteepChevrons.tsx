import type { ComponentProps } from 'react';
import Mapbox from '@rnmapbox/maps';
import steepChevronsJson from '../../../data/json/steep_chevrons.json';
import { isLightColor } from '../../utils/color';
import { getTrail } from '../../utils/trails';

type SymbolLayerProps = ComponentProps<typeof Mapbox.SymbolLayer>;
type SymbolStyle = NonNullable<SymbolLayerProps['style']>;
type Expression = NonNullable<SymbolLayerProps['filter']>;

const chevrons = steepChevronsJson as GeoJSON.FeatureCollection;

// All are 96 pixels wide, so an iconSize of 0.2 shows them at 19 points.
const IMAGES = {
  steep: require('../../../assets/chevrons/steep.png'),
  verySteep: require('../../../assets/chevrons/verySteep.png'),
  steepInk: require('../../../assets/chevrons/steepInk.png'),
  verySteepInk: require('../../../assets/chevrons/verySteepInk.png'),
  steepWhite: require('../../../assets/chevrons/steepWhite.png'),
  verySteepWhite: require('../../../assets/chevrons/verySteepWhite.png'),
};

/** Drawn at their own spot and angle even when they touch a name or each other. */
const FIXED: SymbolStyle = {
  iconRotate: ['get', 'bearing'],
  iconRotationAlignment: 'map',
  iconAllowOverlap: true,
  iconIgnorePlacement: true,
};

const getImage = (suffix: 'Ink' | 'White' | ''): SymbolStyle['iconImage'] => [
  'case',
  ['get', 'isVerySteep'],
  `verySteep${suffix}`,
  `steep${suffix}`,
];

/** From far away only very steep sections are marked. The others fade in. */
const getMarkOpacity = (opacity: number): SymbolStyle['iconOpacity'] => [
  'interpolate',
  ['linear'],
  ['zoom'],
  13.7,
  ['case', ['get', 'isVerySteep'], opacity, 0],
  14.2,
  opacity,
];

/** Adds the chevrons between the others as there is room for them. A pair needs more of it. */
const showUpToRank = (rank: number, pairRank: number): Expression => [
  'case',
  ['<=', ['get', 'rank'], ['case', ['get', 'isVerySteep'], pairRank, rank]],
  1,
  0,
];
const SELECTED_OPACITY: SymbolStyle['iconOpacity'] = [
  'step',
  ['zoom'],
  showUpToRank(0, 0),
  13.5,
  showUpToRank(1, 0),
  13.9,
  showUpToRank(1, 1),
  14.5,
  showUpToRank(2, 1),
  14.9,
  showUpToRank(2, 2),
  15.5,
  showUpToRank(3, 2),
  15.9,
  showUpToRank(3, 3),
];

interface Props {
  selectedId: string | null;
  /** Fades the marks so that something drawn over the trails stands out. */
  isDimmed: boolean;
}

/** Marks where trails are steep: one chevron pointing uphill, or two where it is very steep. */
export default function SteepChevrons({ selectedId, isDimmed }: Props) {
  const isFaded = isDimmed || selectedId !== null;
  const selectedColor = selectedId === null ? undefined : getTrail(selectedId)?.color;
  const isOnSelected: Expression = ['==', ['get', 'trailId'], selectedId ?? ''];

  return (
    <>
      <Mapbox.Images images={IMAGES} />
      <Mapbox.ShapeSource id="steep-chevrons-source" shape={chevrons}>
        <Mapbox.SymbolLayer
          id="steep-marks-layer"
          filter={['all', ['==', ['get', 'rank'], 0], ['!', isOnSelected]]}
          style={{
            ...FIXED,
            iconImage: getImage(''),
            iconSize: ['interpolate', ['linear'], ['zoom'], 12, 0.11, 13.5, 0.14, 15, 0.2, 18, 0.27],
            iconOpacity: getMarkOpacity(isFaded ? 0.45 : 1),
          }}
        />
        <Mapbox.SymbolLayer
          id="steep-selected-layer"
          filter={isOnSelected}
          style={{
            ...FIXED,
            iconImage: getImage(selectedColor && isLightColor(selectedColor) ? 'Ink' : 'White'),
            iconSize: 0.13,
            iconOpacity: SELECTED_OPACITY,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
}
