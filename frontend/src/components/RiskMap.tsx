import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { FIRST_RESPONDER_COLORS, type FirstResponderResult, type FirstResponderType, type PropertyRiskProfile } from '../lib/api';

interface RiskMapProps {
  profile: PropertyRiskProfile | null;
  // Only the most recently clicked "nearest ___" result, if any — see
  // App.tsx's handleFindResponder for why only one is ever kept at a time.
  responder: { type: FirstResponderType; result: FirstResponderResult } | null;
}

// A free, keyless raster basemap — enough to prove the connector pattern.
// OSM's public tile server asks that production apps self-host or use a
// paid tile provider instead of hammering their servers directly; fine for
// local development, but swap this before this goes anywhere near real traffic.
const OSM_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

// Same dataset as the flood connector (backend/src/connectors/flood.ts), but
// requested as a WMS map image instead of WFS features — this renders every
// designated floodplain in the visible map area, not just the one polygon
// (if any) matching the searched property. {bbox-epsg-3857} is MapLibre's
// own template token for tile-aligned WMS requests, not something we build
// by hand. Verified live before wiring this in: GetMap with these params
// returns a real transparent PNG.
const FLOODPLAIN_WMS_SOURCE = 'floodplain-wms';
const FLOODPLAIN_WMS_LAYER = 'floodplain-wms-layer';
const FLOODPLAIN_WMS_URL =
  'https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows' +
  '?service=WMS&version=1.3.0&request=GetMap' +
  '&layers=pub:WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW' +
  '&styles=&format=image/png&transparent=true' +
  '&width=256&height=256&crs=EPSG:3857&bbox={bbox-epsg-3857}';

const FIRST_RESPONDER_TYPES: FirstResponderType[] = ['POLICE', 'FIRE', 'AMBULANCE'];

export function RiskMap({ profile, responder }: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const responderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [showFloodplains, setShowFloodplains] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OSM_RASTER_STYLE,
      center: [-123.1, 49.25],
      zoom: 9,
    });
    mapRef.current = map;

    const addFloodplainLayer = () => {
      map.addSource(FLOODPLAIN_WMS_SOURCE, {
        type: 'raster',
        tiles: [FLOODPLAIN_WMS_URL],
        tileSize: 256,
        attribution: '© Province of British Columbia',
      });
      map.addLayer({
        id: FLOODPLAIN_WMS_LAYER,
        type: 'raster',
        source: FLOODPLAIN_WMS_SOURCE,
        paint: { 'raster-opacity': 0.55 },
        layout: { visibility: 'none' },
      });
    };

    if (map.isStyleLoaded()) addFloodplainLayer();
    else map.once('load', addFloodplainLayer);

    // REAL BUG, FOUND AND FIXED: MapLibre sizes its internal canvas once at
    // creation and only re-measures on the window's own resize event — it
    // has no way to know the *container* div changed size for some other
    // reason. This container does: it's a flex-1 sibling of the results
    // card above it, which grows by several rows as flood/fire/crime badges
    // and then the three "nearest ___" results render in. Confirmed live:
    // after two responder results were showing, `fitBounds` positioned two
    // of the three markers above and below the visibly rendered map
    // area — MapLibre was still projecting against the taller canvas size
    // measured at initial mount, before those rows existed. A ResizeObserver
    // on the container calling `map.resize()` keeps MapLibre's internal size
    // in sync with whatever the flex layout actually gives it.
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(containerRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  function toggleFloodplains() {
    const map = mapRef.current;
    if (!map || !map.getLayer(FLOODPLAIN_WMS_LAYER)) return;
    const next = !showFloodplains;
    map.setLayoutProperty(FLOODPLAIN_WMS_LAYER, 'visibility', next ? 'visible' : 'none');
    setShowFloodplains(next);
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !profile) return;

    const applyLayers = () => {
      const { lat, lng } = profile.geocode;
      map.flyTo({ center: [lng, lat], zoom: 15 });

      markerRef.current?.remove();
      markerRef.current = new maplibregl.Marker({ color: '#2F6E6B' }).setLngLat([lng, lat]).addTo(map);

      const sourceId = 'floodplain';
      if (map.getLayer('floodplain-fill')) map.removeLayer('floodplain-fill');
      if (map.getLayer('floodplain-outline')) map.removeLayer('floodplain-outline');
      if (map.getSource(sourceId)) map.removeSource(sourceId);

      if (profile.flood.available) {
        const featureCollection = {
          type: 'FeatureCollection',
          features: profile.flood.features
            .filter((f) => f.geometry)
            .map((f) => ({
              type: 'Feature',
              geometry: f.geometry,
              properties: { floodplainName: f.floodplainName },
            })),
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
        map.addSource(sourceId, { type: 'geojson', data: featureCollection as any });
        map.addLayer({
          id: 'floodplain-fill',
          type: 'fill',
          source: sourceId,
          paint: { 'fill-color': '#6FA5C4', 'fill-opacity': 0.35 },
        });
        map.addLayer({
          id: 'floodplain-outline',
          type: 'line',
          source: sourceId,
          paint: { 'line-color': '#3A7C9C', 'line-width': 1.5 },
        });
      }
    };

    if (map.isStyleLoaded()) applyLayers();
    else map.once('load', applyLayers);
  }, [profile]);

  // Draws a marker + driving-route line for the single most-recently-clicked
  // "nearest ___" result, colour-matched to its button in App.tsx. Only one
  // is ever shown: clicking a new (or the same) button replaces whatever was
  // there before, on purpose — three overlaid routes at once read as
  // clutter, not comparison, per explicit request. Independent of the effect
  // above so clicking a responder button doesn't re-fetch or redraw the
  // property's own flood/marker layers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyResponder = () => {
      // Each result row adds visible height above the map, shrinking this
      // flex-1 container — but the ResizeObserver above reacts to that
      // asynchronously, and `fitBounds` below needs the map to already know
      // its NEW size before it runs, not after. Confirmed live: without this,
      // fitBounds computed camera bounds against the container's stale
      // (taller, pre-shrink) size, positioning markers above/below the
      // actually-visible map area. Calling `resize()` synchronously here
      // closes that race outright, independent of when the observer fires.
      map.resize();

      responderMarkerRef.current?.remove();
      responderMarkerRef.current = null;
      for (const type of FIRST_RESPONDER_TYPES) {
        const layerId = `responder-route-${type}`;
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getSource(layerId)) map.removeSource(layerId);
      }

      if (!profile || !responder || !responder.result.available) return;
      const { type, result } = responder;
      const color = FIRST_RESPONDER_COLORS[type];

      responderMarkerRef.current = new maplibregl.Marker({ color })
        .setLngLat([result.facility.lng, result.facility.lat])
        .setPopup(new maplibregl.Popup({ offset: 16 }).setText(result.facility.name))
        .addTo(map);

      const layerId = `responder-route-${type}`;
      map.addSource(layerId, {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
          geometry: result.routeGeometry as any,
        },
      });
      map.addLayer({
        id: layerId,
        type: 'line',
        source: layerId,
        paint: { 'line-color': color, 'line-width': 3, 'line-dasharray': [2, 1] },
      });

      const bounds = new maplibregl.LngLatBounds(
        [profile.geocode.lng, profile.geocode.lat],
        [profile.geocode.lng, profile.geocode.lat],
      );
      bounds.extend([result.facility.lng, result.facility.lat]);
      map.fitBounds(bounds, { padding: 60, maxZoom: 15 });
    };

    // REAL BUG, FOUND AND FIXED: this used to gate on
    // `map.isStyleLoaded() ? applyResponder() : map.once('load', applyResponder)`,
    // copied from the map-initialization effect above where it's correct. It's
    // wrong here: MapLibre's 'load' event fires exactly once per map instance,
    // at initial style load. By the time this effect can ever run, `profile`
    // is already set, meaning the map has already loaded once. But
    // `isStyleLoaded()` can transiently read false any time sources are still
    // fetching tiles — e.g. right after the previous click's `fitBounds` pans
    // to a new area — and registering `once('load', ...)` at that moment
    // waits for an event that will never fire again, silently dropping that
    // click's marker/route forever. Confirmed live: clicking "Nearest Police
    // Station" then "Nearest Fire Hall" only ever showed the police marker —
    // the fire click's effect ran, hit this branch, and its callback never
    // fired. Since the map is guaranteed already loaded by the time
    // `responder` can be non-null, this effect can just run directly.
    applyResponder();
  }, [responder, profile]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      <button
        type="button"
        onClick={toggleFloodplains}
        className={`absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
          showFloodplains
            ? 'border-sky-600 bg-sky-600 text-white'
            : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
        }`}
        title="Toggle every BC-designated floodplain visible on the map, not just this property's — same dataset as the flood badge above."
      >
        <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: showFloodplains ? '#fff' : '#6FA5C4' }} />
        {showFloodplains ? 'Hide' : 'Show'} floodplains
      </button>
    </div>
  );
}
