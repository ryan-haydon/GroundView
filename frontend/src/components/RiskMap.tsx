import { useEffect, useRef } from 'react';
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

export function RiskMap({ profile }: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    mapRef.current = new maplibregl.Map({
      container: containerRef.current,
      style: OSM_RASTER_STYLE,
      center: [-123.1, 49.25],
      zoom: 9,
    });
  }, []);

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

  return <div ref={containerRef} className="h-full w-full" />;
}
