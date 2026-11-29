import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  CRIME_OVERLAY_COLORS,
  CRIME_OVERLAY_THRESHOLDS,
  crimeOverlayColorFor,
  fetchCrimeOverlay,
  fetchFloodplainAt,
  FIRST_RESPONDER_COLORS,
  type AssessedValueResult,
  CHILDCARE_COLOR,
  type ChildcareResult,
  type FirstResponderResult,
  type FirstResponderType,
  LIQUOR_STORE_COLOR,
  type NearbyChildcareCentre,
  type NearbyLiquorStore,
  type NearbyPermit,
  type NearbySchool,
  type PropertyRiskProfile,
  SCHOOLS_COLOR,
} from '../lib/api';
import { InfoTooltip } from './InfoTooltip';

function formatCurrency(value: number): string {
  return `$${value.toLocaleString()}`;
}

// Same inline-HTML-string popup pattern as the floodplain/crime-overlay
// popups below — MapLibre popups render raw HTML, not React, so this app's
// styled InfoTooltip component can't be reused here directly. Shown
// whenever the property marker exists, not just for Vancouver: an honest
// "why not" (out of scope, strata, etc.) is still useful, same reasoning as
// every other connector's `reason` field in this app.
function assessedValuePopupHtml(assessedValue: AssessedValueResult): string {
  if (!assessedValue.available) {
    return (
      `<div style="font:12px system-ui;line-height:1.4;max-width:220px">` +
      `<strong>Assessed value: N/A</strong><br/>` +
      `<span style="color:#78716c">${assessedValue.reason}</span>` +
      `</div>`
    );
  }
  return (
    `<div style="font:12px system-ui;line-height:1.4;max-width:220px">` +
    `<strong>Assessed Value: ${formatCurrency(assessedValue.totalValue)}</strong><br/>` +
    `Land ${formatCurrency(assessedValue.landValue)} + Improvements ${formatCurrency(assessedValue.improvementValue)}<br/>` +
    `<span style="color:#78716c">${assessedValue.assessmentYear} BC Assessment roll` +
    (assessedValue.yearBuilt ? ` · built ${assessedValue.yearBuilt}` : '') +
    `</span>` +
    `</div>`
  );
}

// Same word-casing cleanup as App.tsx's titleCaseStreet, duplicated rather
// than shared — this file builds a raw HTML string for a MapLibre popup, not
// JSX, so pulling in a cross-file helper buys nothing. "833 W PENDER
// STREET, Vancouver, BC V6C 1K7" -> "833 W Pender Street"; trailing
// city/province/postal is dropped since the pin itself is already at the
// exact point.
function titleCaseStreet(address: string): string {
  const street = address.split(',')[0] ?? address;
  return street
    .toLowerCase()
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function formatPermitDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
}

// The "most critical info" for a permit pin, per the sidebar list it's
// clicked from (App.tsx's NearbyPermitsSection) — type of work, value, and
// issue date are what makes one permit worth raising in a listing
// conversation over another; the permit number is included as a footer for
// anyone who wants to look the real record up on Vancouver's open data
// portal, not as a headline figure.
function permitPopupHtml(permit: NearbyPermit): string {
  return (
    `<div style="font:12px system-ui;line-height:1.4;max-width:240px">` +
    `<strong>${permit.typeOfWork}</strong><br/>` +
    `${titleCaseStreet(permit.address)}<br/>` +
    `${formatCurrency(permit.projectValue)} · issued ${formatPermitDate(permit.issueDate)}<br/>` +
    `<span style="color:#78716c">Permit ${permit.permitNumber}</span>` +
    `</div>`
  );
}

// "The most critical info" for a childcare dot's popup, per explicit
// request — name, service type, and vacancy status first (what a parent
// scans for comparing several dots), address and phone below, CCFRI
// participation and a website link last since they're real but secondary.
// `vacancyStatus` prints its real 3-state value verbatim (see
// ChildcareVacancyStatus) — "Unknown" shown honestly, never folded into
// "None reported" just to make the popup read as more decisive than the
// source data actually is.
function childcarePopupHtml(centre: NearbyChildcareCentre): string {
  const websiteLine = centre.website
    ? `<a href="${centre.website}" target="_blank" rel="noopener">Website</a><br/>`
    : '';
  return (
    `<div style="font:12px system-ui;line-height:1.4;max-width:240px">` +
    `<strong>${centre.name}</strong><br/>` +
    `${centre.serviceType} · Vacancy: ${centre.vacancyStatus}<br/>` +
    `${centre.address}<br/>` +
    (centre.phone ? `${centre.phone}<br/>` : '') +
    websiteLine +
    `<span style="color:#78716c">${centre.ccfriAuthorized ? 'CCFRI-authorized (reduced fees)' : 'Not CCFRI-authorized'}</span>` +
    `</div>`
  );
}

// "Most critical info" for a liquor store dot's popup, per the same brief as
// childcare's — name and address first, phone and store # as secondary
// reference detail for anyone who wants to call ahead or look the exact
// listing up.
function liquorStorePopupHtml(store: NearbyLiquorStore): string {
  return (
    `<div style="font:12px system-ui;line-height:1.4;max-width:240px">` +
    `<strong>${store.name}</strong><br/>` +
    `${titleCaseStreet(store.address)}, ${store.city}<br/>` +
    (store.phone ? `${store.phone}<br/>` : '') +
    `<span style="color:#78716c">BC Liquor Store #${store.storeNumber} · ${store.distanceKm} km away (straight-line)</span>` +
    `</div>`
  );
}

interface RiskMapProps {
  profile: PropertyRiskProfile | null;
  // Only the most recently clicked "nearest ___" result, if any — see
  // App.tsx's handleFindResponder for why only one is ever kept at a time.
  responder: { type: FirstResponderType; result: FirstResponderResult } | null;
  // The permit most recently clicked in the sidebar's "Recent building
  // permits" list, if any — same "only one at a time" pattern as responder,
  // for the same reason: several pins from unrelated list rows would read
  // as clutter, not as a specific answer to "show me that one on the map."
  selectedPermit?: NearbyPermit | null;
  // When provided (Homeowner view's "Nearby Amenities" box), the schools
  // layer's visibility is controlled by the parent — which owns the actual
  // toggle button — instead of by this map's own floating one; see the
  // [showSchools] effect and the JSX below for how the two modes share one
  // code path. Agent/Underwriter don't pass this, so their map keeps its own
  // floating button exactly as before — this app's design brief scoped the
  // "Nearby Amenities" box to Homeowner only.
  showSchools?: boolean;
  // Childcare has no "uncontrolled" mode at all, unlike schools — it isn't
  // free/bundled data, so there's nothing for RiskMap to fetch on its own.
  // App.tsx's Homeowner-only "Nearby Amenities" box owns the fetch (see
  // handleToggleChildcare) and hands the result down here already resolved;
  // RiskMap only ever renders whatever `childcare`/`showChildcare` say.
  childcare?: ChildcareResult | null;
  showChildcare?: boolean;
  // Liquor stores are back to schools' shape, not childcare's — bundled,
  // free data that arrives as part of `profile.liquorStores` (see
  // LiquorStoresResult in types.ts for why: once geocoded, there's nothing
  // slow left to fetch). So unlike childcare there's no separate data prop
  // here at all, just the same visibility-only toggle showSchools uses —
  // read directly from `profile` in the [profile] effect below. Homeowner-
  // only per explicit request, same as childcare: no internal/uncontrolled
  // floating-button mode exists for this one at all.
  showLiquorStores?: boolean;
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

// The floodplain layer is a raster WMS image (just pixels), not vector
// features — MapLibre can't query "what's under this click" against a
// raster the way it can for the crime overlay's GeoJSON layers. Fetching
// the full ~130-polygon province-wide dataset to make it clickable as a
// vector layer instead was tested and rejected: unlike the crime overlay's
// 7 compact CMA shapes, floodplain polygons are long, thin, river-following
// shapes across the whole province — verified live, the unfiltered dataset
// is ~8.9MB and doesn't shrink much with generalization the way compact
// polygons do. So instead, a click (while this layer is showing) fires the
// same verified point-in-polygon query the property lookup already uses,
// just for the clicked point — see /api/floodplain-at.
const FLOODPLAIN_CATALOGUE_URL = 'https://catalogue.data.gov.bc.ca/dataset/mapped-floodplains-in-bc-historical';

const FIRST_RESPONDER_TYPES: FirstResponderType[] = ['POLICE', 'FIRE', 'AMBULANCE'];

const CRIME_OVERLAY_SOURCE = 'crime-overlay';
const CRIME_OVERLAY_FILL_LAYER = 'crime-overlay-fill';
const CRIME_OVERLAY_OUTLINE_LAYER = 'crime-overlay-outline';

// The rest-of-BC background, added BEFORE the CMA layers above so it always
// paints underneath them (they geographically overlap — every CMA sits
// inside the province). Visually distinct on purpose (lower opacity, dashed
// outline) so it never reads as the same kind of number as the 7 CMAs.
const CRIME_OVERLAY_PROVINCIAL_SOURCE = 'crime-overlay-provincial';
const CRIME_OVERLAY_PROVINCIAL_FILL_LAYER = 'crime-overlay-provincial-fill';
const CRIME_OVERLAY_PROVINCIAL_OUTLINE_LAYER = 'crime-overlay-provincial-outline';

const CRIME_OVERLAY_LAYERS = [
  CRIME_OVERLAY_PROVINCIAL_FILL_LAYER,
  CRIME_OVERLAY_PROVINCIAL_OUTLINE_LAYER,
  CRIME_OVERLAY_FILL_LAYER,
  CRIME_OVERLAY_OUTLINE_LAYER,
];

// Small dots, not full Markers like the property/first-responder pins —
// there can be a few dozen of these within a single search's radius, and a
// GeoJSON circle layer (same pattern as the crime overlay above) renders
// that far more cheaply than that many individual Marker DOM elements.
// Shared by all three amenity dot layers. Measured in screen pixels, not map
// units, so zooming never makes the click target bigger — 6px was fiddly to
// hit with a mouse, 7px with the white outline is comfortable.
const DOT_RADIUS = 7;

const SCHOOLS_SOURCE = 'schools';
const SCHOOLS_LAYER = 'schools-circle';

// Same small-dots-not-Markers reasoning as SCHOOLS_LAYER above — a 3km
// radius around a dense area can return 100+ centres (confirmed live: 133
// near one real Vancouver test address), which would be far too many
// individual Marker DOM elements.
const CHILDCARE_SOURCE = 'childcare';
const CHILDCARE_LAYER = 'childcare-circle';

// Bundled data like SCHOOLS_LAYER (read from `profile.liquorStores`, created
// in the same [profile] effect), so this doesn't need its own arrival-driven
// effect the way CHILDCARE_LAYER does.
const LIQUOR_STORES_SOURCE = 'liquor-stores';
const LIQUOR_STORES_LAYER = 'liquor-stores-circle';

export function RiskMap({
  profile,
  responder,
  selectedPermit = null,
  showSchools: showSchoolsProp,
  childcare = null,
  showChildcare = false,
  showLiquorStores = false,
}: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const responderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const permitMarkerRef = useRef<maplibregl.Marker | null>(null);
  const crimeOverlayPopupRef = useRef<maplibregl.Popup | null>(null);
  const crimeOverlayLoadedRef = useRef(false);
  const floodplainPopupRef = useRef<maplibregl.Popup | null>(null);
  const schoolsPopupRef = useRef<maplibregl.Popup | null>(null);
  const childcarePopupRef = useRef<maplibregl.Popup | null>(null);
  const liquorStoresPopupRef = useRef<maplibregl.Popup | null>(null);
  // Mirrors showFloodplains for the map's click handler below, which is
  // registered once at map creation — a plain closure over the state value
  // would go stale after the first toggle.
  const showFloodplainsRef = useRef(false);
  // Same reason, plus one more: the schools source/layer itself gets
  // removed and re-added on every new property search (see the [profile]
  // effect below), so this also carries the user's toggle choice forward
  // across searches — a fresh layer is added already showing/hidden to
  // match, rather than resetting to hidden on every search.
  const showSchoolsRef = useRef(false);
  // Same as showSchoolsRef, for the same reason (LIQUOR_STORES_LAYER is
  // recreated inside the same [profile] effect) — reads the latest
  // `showLiquorStores` prop without needing it in that effect's dependency
  // array, which would otherwise tear down and rebuild every layer on every
  // toggle click instead of just flipping visibility.
  const showLiquorStoresRef = useRef(false);
  const [showFloodplains, setShowFloodplains] = useState(false);
  const [showCrimeOverlay, setShowCrimeOverlay] = useState(false);
  const [crimeOverlayLoading, setCrimeOverlayLoading] = useState(false);
  const [crimeOverlayError, setCrimeOverlayError] = useState<string | null>(null);
  const [showSchoolsState, setShowSchoolsState] = useState(false);
  // "Controlled" (Homeowner's external box) vs "uncontrolled" (this map's
  // own floating button, everywhere else) — see RiskMapProps.showSchools.
  const schoolsExternallyControlled = showSchoolsProp !== undefined;
  const showSchools = schoolsExternallyControlled ? showSchoolsProp! : showSchoolsState;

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

    // Only meaningful while the floodplain layer is actually showing —
    // guarded via the ref above rather than by attaching/detaching this
    // listener on every toggle.
    map.on('click', async (e) => {
      if (!showFloodplainsRef.current) return;
      const { lat, lng } = e.lngLat;

      floodplainPopupRef.current?.remove();
      floodplainPopupRef.current = new maplibregl.Popup({ offset: 8 })
        .setLngLat(e.lngLat)
        .setHTML('<div style="font:12px system-ui">Checking floodplain…</div>')
        .addTo(map);

      let result;
      try {
        result = await fetchFloodplainAt(lat, lng);
      } catch (err) {
        floodplainPopupRef.current?.setHTML(
          `<div style="font:12px system-ui;color:#b91c1c">${err instanceof Error ? err.message : 'Request failed'}</div>`,
        );
        return;
      }

      if (!result.available) {
        floodplainPopupRef.current?.setHTML(
          `<div style="font:12px system-ui;line-height:1.4;max-width:200px">` +
            `No floodplain study on file here.<br/>` +
            `<a href="${FLOODPLAIN_CATALOGUE_URL}" target="_blank" rel="noopener">View source</a>` +
            `</div>`,
        );
        return;
      }

      const feature = result.features[0];
      const name = feature?.floodplainName?.trim() || feature?.featureName || 'unnamed study area';
      const dateLine = feature?.designationDate ? `Designated: ${feature.designationDate}<br/>` : '';
      floodplainPopupRef.current?.setHTML(
        `<div style="font:12px system-ui;line-height:1.4;max-width:220px">` +
          `<strong>${name}</strong><br/>` +
          dateLine +
          `<a href="${FLOODPLAIN_CATALOGUE_URL}" target="_blank" rel="noopener">View source</a>` +
          `</div>`,
      );
    });

    // Registered once here, by layer id, rather than inside the [profile]
    // effect that actually creates/recreates the SCHOOLS_LAYER source and
    // layer on every search — re-registering there on every search would
    // stack a new duplicate listener each time. MapLibre's layer-scoped
    // event bindings key off the layer id string, not the layer object, so
    // this keeps working across that layer being removed and re-added.
    map.on('mouseenter', SCHOOLS_LAYER, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', SCHOOLS_LAYER, () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('click', SCHOOLS_LAYER, (e) => {
      const feature = e.features?.[0];
      if (!feature) return;
      const { name, type, level, address, distanceKm } = feature.properties as NearbySchool;
      schoolsPopupRef.current?.remove();
      schoolsPopupRef.current = new maplibregl.Popup({ offset: 8 })
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font:12px system-ui;line-height:1.4;max-width:220px">` +
            `<strong>${name}</strong><br/>` +
            `${type} · ${level}<br/>` +
            `${address}<br/>` +
            `<span style="color:#78716c">${distanceKm} km away (straight-line)</span>` +
            `</div>`,
        )
        .addTo(map);
    });

    // Same registered-once-by-layer-id reasoning as SCHOOLS_LAYER above —
    // CHILDCARE_LAYER also gets removed and re-created (see the [childcare]
    // effect below).
    map.on('mouseenter', CHILDCARE_LAYER, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', CHILDCARE_LAYER, () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('click', CHILDCARE_LAYER, (e) => {
      const feature = e.features?.[0];
      if (!feature) return;
      const centre = feature.properties as NearbyChildcareCentre;
      childcarePopupRef.current?.remove();
      childcarePopupRef.current = new maplibregl.Popup({ offset: 8 })
        .setLngLat(e.lngLat)
        .setHTML(childcarePopupHtml(centre))
        .addTo(map);
    });

    // Same registered-once-by-layer-id reasoning as SCHOOLS_LAYER above —
    // LIQUOR_STORES_LAYER is recreated inside the [profile] effect just like
    // SCHOOLS_LAYER, not arrival-driven like CHILDCARE_LAYER.
    map.on('mouseenter', LIQUOR_STORES_LAYER, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', LIQUOR_STORES_LAYER, () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('click', LIQUOR_STORES_LAYER, (e) => {
      const feature = e.features?.[0];
      if (!feature) return;
      const store = feature.properties as NearbyLiquorStore;
      liquorStoresPopupRef.current?.remove();
      liquorStoresPopupRef.current = new maplibregl.Popup({ offset: 8 })
        .setLngLat(e.lngLat)
        .setHTML(liquorStorePopupHtml(store))
        .addTo(map);
    });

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

  function hideCrimeOverlay() {
    const map = mapRef.current;
    if (!map) return;
    for (const layerId of CRIME_OVERLAY_LAYERS) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', 'none');
    }
    setShowCrimeOverlay(false);
  }

  function hideFloodplains() {
    const map = mapRef.current;
    if (!map || !map.getLayer(FLOODPLAIN_WMS_LAYER)) return;
    map.setLayoutProperty(FLOODPLAIN_WMS_LAYER, 'visibility', 'none');
    showFloodplainsRef.current = false;
    setShowFloodplains(false);
  }

  // Not mutually exclusive with floodplains/crime overlay, unlike those two
  // — this is a handful of small point markers, not full-map area shading,
  // so it doesn't visually compete with either overlay the way they compete
  // with each other. Only used by this map's OWN floating button
  // (unreachable, so never called, when schoolsExternallyControlled — see
  // the JSX below) — actually applying the resulting value to the map layer
  // happens in the [showSchools] effect below, the same path an external
  // toggle from Homeowner's box goes through.
  function toggleSchools() {
    setShowSchoolsState((prev) => !prev);
  }

  // Applies whichever value is currently driving showSchools — this map's
  // own state, or the Homeowner box's prop — to the actual map layer, and
  // keeps showSchoolsRef (read by the [profile] effect below when it
  // recreates the layer for a new search) in sync either way.
  useEffect(() => {
    showSchoolsRef.current = showSchools;
    const map = mapRef.current;
    if (map?.getLayer(SCHOOLS_LAYER)) {
      map.setLayoutProperty(SCHOOLS_LAYER, 'visibility', showSchools ? 'visible' : 'none');
    }
  }, [showSchools]);

  // Same as the showSchools effect above, for LIQUOR_STORES_LAYER — the
  // `getLayer` check is what makes this safe pre-style-load, not an
  // isStyleLoaded() call: it's only ever truthy once the [profile] effect
  // has already successfully created the layer, which itself only happens
  // once the style is loaded (see that effect's own guard).
  useEffect(() => {
    showLiquorStoresRef.current = showLiquorStores;
    const map = mapRef.current;
    if (map?.getLayer(LIQUOR_STORES_LAYER)) {
      map.setLayoutProperty(LIQUOR_STORES_LAYER, 'visibility', showLiquorStores ? 'visible' : 'none');
    }
  }, [showLiquorStores]);

  // Only one map overlay is ever shown at a time — turning one on replaces
  // whichever of the other was showing, per explicit request, rather than
  // letting floodplain shading and crime shading stack on top of each other.
  function toggleFloodplains() {
    const map = mapRef.current;
    if (!map || !map.getLayer(FLOODPLAIN_WMS_LAYER)) return;
    const next = !showFloodplains;
    if (next) hideCrimeOverlay();
    map.setLayoutProperty(FLOODPLAIN_WMS_LAYER, 'visibility', next ? 'visible' : 'none');
    showFloodplainsRef.current = next;
    setShowFloodplains(next);
  }

  // Fetched once, lazily, on the first toggle-on — not at map creation like
  // the floodplain WMS layer, since this needs a real API round trip
  // (StatCan boundaries + Crime Severity Index) rather than just pointing at
  // a tile URL. Every toggle after the first just flips layer visibility,
  // same as toggleFloodplains.
  async function toggleCrimeOverlay() {
    const map = mapRef.current;
    if (!map) return;

    if (crimeOverlayLoadedRef.current) {
      const next = !showCrimeOverlay;
      if (next) hideFloodplains();
      for (const layerId of CRIME_OVERLAY_LAYERS) {
        if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', next ? 'visible' : 'none');
      }
      setShowCrimeOverlay(next);
      return;
    }

    hideFloodplains();

    setCrimeOverlayLoading(true);
    setCrimeOverlayError(null);
    try {
      const result = await fetchCrimeOverlay();
      if (!result.available) {
        setCrimeOverlayError(result.reason);
        return;
      }

      // Added FIRST so it paints underneath the CMA layers below — every
      // CMA sits geographically inside the province, so draw order matters.
      if (result.provincial) {
        const provincial = result.provincial;
        map.addSource(CRIME_OVERLAY_PROVINCIAL_SOURCE, {
          type: 'geojson',
          data: {
            type: 'Feature',
            geometry: provincial.geometry,
            properties: { severityIndex: provincial.severityIndex, year: provincial.year },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
          } as any,
        });
        map.addLayer({
          id: CRIME_OVERLAY_PROVINCIAL_FILL_LAYER,
          type: 'fill',
          source: CRIME_OVERLAY_PROVINCIAL_SOURCE,
          // A single static colour, not a data-driven expression — there's
          // only one value for the whole polygon. Lower opacity than the
          // CMA layer on purpose: visually distinct from a locally-measured
          // number, not just legally different — see CrimeOverlayProvincial
          // in lib/api.ts.
          paint: { 'fill-color': crimeOverlayColorFor(provincial.severityIndex), 'fill-opacity': 0.22 },
        });
        map.addLayer({
          id: CRIME_OVERLAY_PROVINCIAL_OUTLINE_LAYER,
          type: 'line',
          source: CRIME_OVERLAY_PROVINCIAL_SOURCE,
          paint: { 'line-color': '#78716c', 'line-width': 1, 'line-dasharray': [3, 2] },
        });

        map.on('mouseenter', CRIME_OVERLAY_PROVINCIAL_FILL_LAYER, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', CRIME_OVERLAY_PROVINCIAL_FILL_LAYER, () => {
          map.getCanvas().style.cursor = '';
        });
        map.on('click', CRIME_OVERLAY_PROVINCIAL_FILL_LAYER, (e) => {
          const feature = e.features?.[0];
          if (!feature) return;
          const { severityIndex, year } = feature.properties as { severityIndex: number; year: number };
          crimeOverlayPopupRef.current?.remove();
          crimeOverlayPopupRef.current = new maplibregl.Popup({ offset: 8 })
            .setLngLat(e.lngLat)
            .setHTML(
              `<div style="font:12px system-ui;line-height:1.4;max-width:220px">` +
                `<strong>British Columbia</strong> (province-wide)<br/>` +
                `Crime Risk Score: ${severityIndex.toLocaleString()} (${year})<br/>` +
                `<span style="color:#78716c">This is one province-wide figure applied everywhere outside the 7 shaded metro areas — not measured specifically for this location.</span>` +
                `</div>`,
            )
            .addTo(map);
        });
      }

      const featureCollection = {
        type: 'FeatureCollection',
        features: result.features.map((f) => ({
          type: 'Feature',
          geometry: f.geometry,
          properties: { cmaName: f.cmaName, severityIndex: f.severityIndex, year: f.year },
        })),
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
      map.addSource(CRIME_OVERLAY_SOURCE, { type: 'geojson', data: featureCollection as any });
      map.addLayer({
        id: CRIME_OVERLAY_FILL_LAYER,
        type: 'fill',
        source: CRIME_OVERLAY_SOURCE,
        paint: {
          // Same 85/115/160 breakpoints as the property badge's colour
          // scale — see CRIME_OVERLAY_THRESHOLDS in lib/api.ts.
          'fill-color': [
            'step',
            ['get', 'severityIndex'],
            CRIME_OVERLAY_COLORS.low,
            CRIME_OVERLAY_THRESHOLDS.moderate,
            CRIME_OVERLAY_COLORS.moderate,
            CRIME_OVERLAY_THRESHOLDS.elevated,
            CRIME_OVERLAY_COLORS.elevated,
            CRIME_OVERLAY_THRESHOLDS.high,
            CRIME_OVERLAY_COLORS.high,
          ],
          'fill-opacity': 0.45,
        },
      });
      map.addLayer({
        id: CRIME_OVERLAY_OUTLINE_LAYER,
        type: 'line',
        source: CRIME_OVERLAY_SOURCE,
        paint: { 'line-color': '#57534e', 'line-width': 1 },
      });

      map.on('mouseenter', CRIME_OVERLAY_FILL_LAYER, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', CRIME_OVERLAY_FILL_LAYER, () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', CRIME_OVERLAY_FILL_LAYER, (e) => {
        const feature = e.features?.[0];
        if (!feature) return;
        const { cmaName, severityIndex, year } = feature.properties as {
          cmaName: string;
          severityIndex: number;
          year: number;
        };
        crimeOverlayPopupRef.current?.remove();
        crimeOverlayPopupRef.current = new maplibregl.Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div style="font:12px system-ui;line-height:1.4"><strong>${cmaName}</strong><br/>Crime Risk Score: ${severityIndex.toLocaleString()} (${year})</div>`,
          )
          .addTo(map);
      });

      crimeOverlayLoadedRef.current = true;
      setShowCrimeOverlay(true);
    } catch (err) {
      setCrimeOverlayError(err instanceof Error ? err.message : 'Crime overlay is unavailable');
    } finally {
      setCrimeOverlayLoading(false);
    }
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !profile) return;

    const applyLayers = () => {
      const { lat, lng } = profile.geocode;
      // MapLibre's default flyTo duration scales with distance and takes
      // several seconds from the province-wide start view — long enough that a
      // first search reads as "nothing happened" for a moment.
      map.flyTo({ center: [lng, lat], zoom: 15, duration: 1800 });

      markerRef.current?.remove();
      markerRef.current = new maplibregl.Marker({ color: '#2F6E6B' })
        .setLngLat([lng, lat])
        .setPopup(new maplibregl.Popup({ offset: 25 }).setHTML(assessedValuePopupHtml(profile.assessedValue)))
        .addTo(map);
      // Auto-opened only when there's a real number to show — for every
      // other address (outside Vancouver, strata, etc.) the marker still
      // carries the popup with its honest reason, just one click away
      // instead of covering the map by default for the common case.
      if (profile.assessedValue.available) markerRef.current.togglePopup();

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

      if (map.getLayer(SCHOOLS_LAYER)) map.removeLayer(SCHOOLS_LAYER);
      if (map.getSource(SCHOOLS_SOURCE)) map.removeSource(SCHOOLS_SOURCE);

      const schools = profile.schools.available ? profile.schools.schools : [];
      const schoolsFeatureCollection = {
        type: 'FeatureCollection',
        features: schools.map((s) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
          properties: { name: s.name, type: s.type, level: s.level, address: s.address, distanceKm: s.distanceKm },
        })),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
      map.addSource(SCHOOLS_SOURCE, { type: 'geojson', data: schoolsFeatureCollection as any });
      map.addLayer({
        id: SCHOOLS_LAYER,
        type: 'circle',
        source: SCHOOLS_SOURCE,
        paint: {
          'circle-radius': DOT_RADIUS,
          'circle-color': SCHOOLS_COLOR,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
        // Carries the toggle forward across searches — see showSchoolsRef.
        layout: { visibility: showSchoolsRef.current ? 'visible' : 'none' },
      });

      if (map.getLayer(LIQUOR_STORES_LAYER)) map.removeLayer(LIQUOR_STORES_LAYER);
      if (map.getSource(LIQUOR_STORES_SOURCE)) map.removeSource(LIQUOR_STORES_SOURCE);

      const liquorStores = profile.liquorStores.available ? profile.liquorStores.stores : [];
      const liquorStoresFeatureCollection = {
        type: 'FeatureCollection',
        features: liquorStores.map((s) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
          properties: s,
        })),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
      map.addSource(LIQUOR_STORES_SOURCE, { type: 'geojson', data: liquorStoresFeatureCollection as any });
      map.addLayer({
        id: LIQUOR_STORES_LAYER,
        type: 'circle',
        source: LIQUOR_STORES_SOURCE,
        paint: {
          'circle-radius': DOT_RADIUS,
          'circle-color': LIQUOR_STORE_COLOR,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
        // Carries the toggle forward across searches — see showLiquorStoresRef.
        layout: { visibility: showLiquorStoresRef.current ? 'visible' : 'none' },
      });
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

  // Places (or clears) a single pin for whichever permit was most recently
  // clicked in the sidebar list — same single-marker-at-a-time pattern as
  // the responder effect above, and independent of it/the property effect
  // so clicking a permit row doesn't touch either of those. Distinct green
  // from every other marker colour in this app (teal property pin, blue/red/
  // amber responders, purple schools) so it reads as its own thing.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    permitMarkerRef.current?.remove();
    permitMarkerRef.current = null;
    if (!selectedPermit) return;

    map.resize();
    permitMarkerRef.current = new maplibregl.Marker({ color: '#16A34A' })
      .setLngLat([selectedPermit.lng, selectedPermit.lat])
      .setPopup(new maplibregl.Popup({ offset: 25 }).setHTML(permitPopupHtml(selectedPermit)))
      .addTo(map);
    permitMarkerRef.current.togglePopup();
    map.flyTo({ center: [selectedPermit.lng, selectedPermit.lat], zoom: Math.max(map.getZoom(), 16) });
  }, [selectedPermit]);

  // Creates/replaces the childcare circle layer whenever new data arrives —
  // keyed on `childcare` itself, not `profile`, since (unlike schools) this
  // comes from a separate, later-resolving fetch App.tsx triggers only on
  // the first toggle-on click, not as part of the initial property lookup.
  // Also handles the reset case: App.tsx clears `childcare` back to null on
  // every new search (see handleSearch), so this removes the previous
  // address's layer/source entirely rather than leaving stale dots on the
  // map pointing at the wrong property.
  //
  // REAL BUG, FOUND AND FIXED: this effect also runs once at RiskMap's own
  // first mount (with `childcare` still null, before any click has
  // happened), which lands well before the map's style has actually
  // finished loading — MapLibre throws "Style is not done loading" from
  // addSource/addLayer/removeLayer in that window. Confirmed live: toggling
  // "Show Nearby Childcare" right after a fresh page load crashed the whole
  // RiskMap component. The `isStyleLoaded()`/`once('load', ...)` guard here
  // is the same one the SCHOOLS_LAYER effect and the floodplain layer use,
  // and — unlike the *different* stale-'load'-listener bug documented on the
  // responder effect below — is safe for an effect whose very first
  // meaningful run is legitimately the map's first-ever load: `childcare`
  // only changes again long after that (a 2-3 second fetch, or a later
  // search), by which point isStyleLoaded() is simply true and this never
  // re-registers 'load' at all.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyChildcareLayer = () => {
      if (map.getLayer(CHILDCARE_LAYER)) map.removeLayer(CHILDCARE_LAYER);
      if (map.getSource(CHILDCARE_SOURCE)) map.removeSource(CHILDCARE_SOURCE);

      const centres = childcare?.available ? childcare.centres : [];
      if (centres.length === 0) return;

      const featureCollection = {
        type: 'FeatureCollection',
        features: centres.map((c) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [c.lng, c.lat] },
          properties: c,
        })),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids depending on @types/geojson for one field
      map.addSource(CHILDCARE_SOURCE, { type: 'geojson', data: featureCollection as any });
      map.addLayer({
        id: CHILDCARE_LAYER,
        type: 'circle',
        source: CHILDCARE_SOURCE,
        paint: {
          'circle-radius': DOT_RADIUS,
          'circle-color': CHILDCARE_COLOR,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
        layout: { visibility: showChildcare ? 'visible' : 'none' },
      });
    };

    if (map.isStyleLoaded()) applyChildcareLayer();
    else map.once('load', applyChildcareLayer);
  }, [childcare]);

  // Toggles the already-created layer's visibility — separate from the
  // effect above so re-clicking the toggle after data has already loaded
  // just flips one paint property instead of re-creating the source/layer,
  // same split as the schools [showSchools] effect elsewhere in this file.
  // Guarded the same way: `showChildcare` can flip (App.tsx toggles it
  // straight to `false` on every new search) before the layer above has
  // ever been created for a style-not-loaded-yet map, and setLayoutProperty
  // has the same "Style is not done loading" failure mode as addLayer.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getLayer(CHILDCARE_LAYER)) return;
    map.setLayoutProperty(CHILDCARE_LAYER, 'visibility', showChildcare ? 'visible' : 'none');
  }, [showChildcare]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-1.5">
        <InfoTooltip
          side="left"
          trigger={
            <button
              type="button"
              onClick={toggleFloodplains}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
                showFloodplains
                  ? 'border-sky-600 bg-sky-600 text-white'
                  : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: showFloodplains ? '#fff' : '#6FA5C4' }} />
              {showFloodplains ? 'Hide' : 'Show'} floodplains
            </button>
          }
        >
          <p className="text-neutral-600">
            Toggle every BC-designated floodplain visible on the map, not just this property's — same dataset as the
            flood badge above. Click a shaded area for its name and source.
          </p>
        </InfoTooltip>

        <InfoTooltip
          side="left"
          trigger={
            <button
              type="button"
              onClick={toggleCrimeOverlay}
              disabled={crimeOverlayLoading}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm disabled:cursor-wait disabled:opacity-60 ${
                showCrimeOverlay
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <span
                className="h-2 w-2 rounded-sm"
                style={{ backgroundColor: showCrimeOverlay ? '#fff' : CRIME_OVERLAY_COLORS.elevated }}
              />
              {crimeOverlayLoading ? 'Loading…' : showCrimeOverlay ? 'Hide crime overlay' : 'Show crime overlay'}
            </button>
          }
        >
          <p className="text-neutral-600">
            Shade BC by Crime Severity Index — solid colour for the 7 named metro areas with their own number, a
            lighter dashed-outline background for the rest of the province sharing one province-wide figure. Not
            tied to any specific address.
          </p>
        </InfoTooltip>

        {!schoolsExternallyControlled && profile?.schools.available && profile.schools.schools.length > 0 && (
          <InfoTooltip
            side="left"
            trigger={
              <button
                type="button"
                onClick={toggleSchools}
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
                  showSchools
                    ? 'text-white shadow-sm'
                    : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                }`}
                style={showSchools ? { borderColor: SCHOOLS_COLOR, backgroundColor: SCHOOLS_COLOR } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: showSchools ? '#fff' : SCHOOLS_COLOR }}
                />
                {showSchools ? 'Hide' : 'Show'} nearby schools
              </button>
            }
          >
            <p className="text-neutral-600">
              {profile.schools.schools.length} public and independent school
              {profile.schools.schools.length === 1 ? '' : 's'} within {profile.schools.radiusKm}km (straight-line),
              from Statistics Canada's Open Database of Educational Facilities. Click a dot for its name, type, and
              distance — not attendance-zone boundaries, and not a ranking (BC has no open province-wide catchment
              data, and the one well-known BC school ranking is copyrighted).
            </p>
          </InfoTooltip>
        )}

        {crimeOverlayError && (
          <p className="max-w-[220px] rounded-md border border-red-300 bg-red-50 px-2 py-1 text-right text-[11px] text-red-700 shadow-sm">
            {crimeOverlayError}
          </p>
        )}
      </div>

      {showCrimeOverlay && (
        <div className="absolute bottom-3 left-3 z-10 rounded-md border border-neutral-200 bg-white px-2.5 py-2 text-[11px] shadow-sm">
          <p className="mb-1 font-medium text-neutral-700">Crime Severity Index</p>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CRIME_OVERLAY_COLORS.low }} />
            <span className="text-neutral-600">
              &lt;{CRIME_OVERLAY_THRESHOLDS.moderate}
            </span>
            <span className="ml-2 h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CRIME_OVERLAY_COLORS.moderate }} />
            <span className="text-neutral-600">
              {CRIME_OVERLAY_THRESHOLDS.moderate}–{CRIME_OVERLAY_THRESHOLDS.elevated}
            </span>
            <span className="ml-2 h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CRIME_OVERLAY_COLORS.elevated }} />
            <span className="text-neutral-600">
              {CRIME_OVERLAY_THRESHOLDS.elevated}–{CRIME_OVERLAY_THRESHOLDS.high}
            </span>
            <span className="ml-2 h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CRIME_OVERLAY_COLORS.high }} />
            <span className="text-neutral-600">&gt;{CRIME_OVERLAY_THRESHOLDS.high}</span>
          </div>
          <p className="mt-1 text-neutral-400">
            Solid fill = the 7 named metro areas' own figure. Lighter, dashed-outline background = the single
            province-wide figure applied everywhere else — not measured locally. Click a shaded area for details.
          </p>
        </div>
      )}
    </div>
  );
}
