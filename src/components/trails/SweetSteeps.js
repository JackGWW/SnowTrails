import React from "react";
import Mapbox from "@rnmapbox/maps";
import trail from "../../../data/json/SweetSteeps.json"

const ShowTrail = (props) => {
  return (
      <Mapbox.ShapeSource
        id="SweetSteeps-source"
        shape={{
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: trail.map(coord => [coord.longitude, coord.latitude])
          }
        }}
      >
        <Mapbox.LineLayer
          id="SweetSteeps-line"
          style={{
            lineColor: "#FF9100",
            lineWidth: ['interpolate', ['linear'], ['zoom'], 14, 2, 16, 3, 18, 5],
            lineCap: 'round',
            lineJoin: 'round',
            
          }}
        />
      </Mapbox.ShapeSource>

  );
};

export default ShowTrail;
