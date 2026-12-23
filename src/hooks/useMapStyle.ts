import { useRef, useState } from 'react';
import winterStyle from '../components/map/winterStyle.json';
import { isMapSaved } from '../services/offlineMap';

const { composite, 'winter-dem': dem } = winterStyle.sources;
const DEM_URL = 'mapbox://mapbox.mapbox-terrain-dem-v1';

/**
 * The style names its sources by the address of each tile. That always works, but Mapbox then
 * doesn't look at the map that is saved on the phone.
 */
const LISTED = {
  styleJSON: JSON.stringify(winterStyle),
  /** The heights that the hill shading uses too, so that they are downloaded once. */
  terrain: { tileUrlTemplates: dem.tiles },
};

/**
 * With a url, Mapbox uses the saved map. But it has to look up what is behind the url, and if it
 * can't, it draws nothing at all, not even our own trails.
 */
const SAVED = {
  styleJSON: JSON.stringify({
    ...winterStyle,
    sources: {
      composite: {
        type: composite.type,
        url: 'mapbox://mapbox.mapbox-terrain-v2,mapbox.mapbox-streets-v8',
      },
      'winter-dem': {
        type: dem.type,
        url: DEM_URL,
        tileSize: dem.tileSize,
        maxzoom: dem.maxzoom,
      },
    },
  }),
  terrain: { url: DEM_URL },
};

/** Uses the map that is saved on the phone, if it is there and can be loaded. */
export function useMapStyle() {
  const [isSaved, setIsSaved] = useState(isMapSaved);
  const hasLoaded = useRef(false);

  return {
    ...(isSaved ? SAVED : LISTED),
    /** Changes with the style, because Mapbox can't change where a source gets its tiles. */
    key: isSaved ? 'saved' : 'listed',

    handleStyleLoaded() {
      hasLoaded.current = true;
    },

    /**
     * Call this when the map is shown, loaded or not. A failed download is no reason to give up on
     * the saved map: without a signal Mapbox reports those too, for things it has an older copy of.
     */
    handleOpen() {
      if (!hasLoaded.current) setIsSaved(false);
    },
  };
}
