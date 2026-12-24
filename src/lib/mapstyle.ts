// How the street map looks: OpenFreeMap's OpenStreetMap data in the app's own colours, under the route.

import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

import type { Route } from "./activities";

const HOST = "https://tiles.openfreemap.org";

/** The colour tokens the map is drawn in (globals.css). */
export const MAP_COLORS = ["map-land", "map-park", "map-water", "map-building", "map-road", "muted", "surface", "accent"] as const;
export type MapColors = Record<(typeof MAP_COLORS)[number], string>;

/** The whole map as a MapLibre style. The route is part of it, so it's drawn even when the streets can't load. */
export function mapStyle(colors: MapColors, routes: Route[]): StyleSpecification {
  const streets = { source: "streets", minzoom: 0 };
  const names = {
    type: "symbol",
    ...streets,
    paint: { "text-color": colors.muted, "text-halo-color": colors.surface, "text-halo-width": 1.5 },
  } as const;
  const name = "{name:latin}";
  const road = (id: string, classes: string[], widths: [number, number]): LayerSpecification => ({
    id,
    type: "line",
    ...streets,
    "source-layer": "transportation",
    filter: ["match", ["get", "class"], classes, true, false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": colors["map-road"],
      "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 11, widths[0], 18, widths[1]],
    },
  });
  const line = (id: string, width: number, color: string): LayerSpecification => ({
    id,
    type: "line",
    source: "route",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": width, "line-color": color },
  });

  return {
    version: 8,
    glyphs: `${HOST}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      streets: { type: "vector", url: `${HOST}/planet` },
      route: { type: "geojson", data: { type: "MultiLineString", coordinates: routes } },
      start: { type: "geojson", data: { type: "MultiPoint", coordinates: routes.map((route) => route[0]) } },
      finish: { type: "geojson", data: { type: "MultiPoint", coordinates: routes.map((route) => route.at(-1)!) } },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": colors["map-land"] } },
      {
        id: "green",
        type: "fill",
        ...streets,
        "source-layer": "landcover",
        filter: ["match", ["get", "class"], ["grass", "wood"], true, false],
        paint: { "fill-color": colors["map-park"] },
      },
      { id: "park", type: "fill", ...streets, "source-layer": "park", paint: { "fill-color": colors["map-park"] } },
      { id: "water", type: "fill", ...streets, "source-layer": "water", paint: { "fill-color": colors["map-water"] } },
      { id: "stream", type: "line", ...streets, "source-layer": "waterway", paint: { "line-color": colors["map-water"], "line-width": 1.5 } },
      { id: "building", type: "fill", ...streets, minzoom: 14, "source-layer": "building", paint: { "fill-color": colors["map-building"] } },
      road("path", ["path", "track"], [0.3, 4]),
      road("street", ["minor", "service"], [0.5, 14]),
      road("main-road", ["motorway", "trunk", "primary", "secondary", "tertiary"], [1.5, 24]),
      {
        id: "street-name",
        ...names,
        minzoom: 14,
        "source-layer": "transportation_name",
        layout: { "symbol-placement": "line", "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 11 },
      },
      {
        id: "place-name",
        ...names,
        "source-layer": "place",
        filter: ["match", ["get", "class"], ["city", "town", "village", "suburb", "quarter", "neighbourhood"], true, false],
        layout: { "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 12, "text-max-width": 8 },
      },
      line("route-edge", 8, colors.surface),
      line("route", 4.5, colors.accent),
      // The start is a ring wide enough to show around the finish, for a run that ends where it began.
      {
        id: "start",
        type: "circle",
        source: "start",
        paint: { "circle-radius": 8, "circle-color": colors.surface, "circle-stroke-width": 3, "circle-stroke-color": colors.accent },
      },
      {
        id: "finish",
        type: "circle",
        source: "finish",
        paint: { "circle-radius": 4.5, "circle-color": colors.accent, "circle-stroke-width": 1.5, "circle-stroke-color": colors.surface },
      },
    ],
  };
}
