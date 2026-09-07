import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import type { PropertyRiskProfile } from '../lib/api';

interface RiskMapProps {
  profile: PropertyRiskProfile | null;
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

export function RiskMap({ profile }: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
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
