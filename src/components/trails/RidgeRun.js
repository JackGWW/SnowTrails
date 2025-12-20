import React from "react";
import Mapbox from "@rnmapbox/maps";
import trail from "../../../data/json/RidgeRun.json"

const ShowTrail = (props) => {
  return (
      <Mapbox.ShapeSource
        id="RidgeRun-source"
        shape={{
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: trail.map(coord => [coord.longitude, coord.latitude])
          }
        }}
      >
        <Mapbox.LineLayer
          id="RidgeRun-line"
          style={{
            lineColor: "#2962FF",
            lineWidth: ['interpolate', ['linear'], ['zoom'], 14, 2, 16, 3, 18, 5],
            lineCap: 'round',
            lineJoin: 'round',
            
          }}
        />
      </Mapbox.ShapeSource>

  );
};

export default ShowTrail;
