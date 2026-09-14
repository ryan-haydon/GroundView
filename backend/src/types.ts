// Minimal local GeoJSON geometry type — avoids pulling in @types/geojson for
// what's currently a single loosely-typed pass-through field.
export interface GeoJSONGeometry {
  type: string;
  coordinates: unknown;
}

export interface GeocodeResult {
  query: string;
  matchedName: string;
  lat: number;
  lng: number;
  province: string | null;
  category: string | null;
  source: string;
}

export interface FloodplainFeature {
  floodplainName: string | null;
  featureName: string | null;
  designationDate: string | null;
  geometry: GeoJSONGeometry | null;
}

// Deliberately not a single "risk score." The BC floodplain dataset only
// contains polygons for areas with an actual study on file — there is no
// "confirmed clear" layer for the rest of the province. `available: false`
// means "no study exists here," never "not flood-prone." Collapsing that
// distinction into a risk level would misrepresent what the data actually says.
export type FloodResult =
  | { available: true; inFloodplain: true; features: FloodplainFeature[]; source: string }
  | { available: false; reason: string; source: string };

export type FireRiskTier = 'Low' | 'Moderate' | 'Elevated' | 'High';

// A static, historical wildfire score — daily fire-weather danger (CWFIS)
// was tried and removed: not relevant to the agent/homeowner audience this
// product targets, who care whether an area has historically burned, not
// today's fire-weather forecast. Always `available: true` on a successful
// query, even with fireCount 0: the National Fire Database attempts
// nationwide historical coverage (unlike the flood dataset's studied-areas-
// only design), so "no recorded fires nearby" is itself a real, meaningful
// result — not a coverage gap. `available: false` here means the query
// itself failed, not "no data."
export type FireHistoryResult =
  | {
      available: true;
      fireCount: number;
      totalHectares: number;
      annualizedHaPerYear: number;
      tier: FireRiskTier;
      recordStartYear: number;
      mostRecentYear: number | null;
      radiusKm: number;
      source: string;
    }
  | { available: false; reason: string; source: string };

export type SeismicRiskTier = 'Low' | 'Moderate' | 'Elevated' | 'High';

// Peak ground acceleration (in g) from NRCan's live NBCC 2020 Seismic Hazard
// Tool — the same government-maintained CanadaSHM6 model structural
// engineers use for real building design under the current building code,
// not an estimate or a third-party product. Queried at Site Class C (the
// code's long-standing generic "firm ground" reference condition — this
// app has no data on any specific property's actual soil) and the code's
// own primary design probability, 2% chance of exceedance in 50 years
// (roughly a 1-in-2475-year event). Always `available: true` on a
// successful query: unlike the flood dataset's studied-areas-only
// coverage, CanadaSHM6 is interpolated across the whole country, so there's
// no "outside coverage" case for any BC address — `available: false` here
// means the query itself failed, not "no data."
export type SeismicResult =
  | {
      available: true;
      pga: number;
      siteClass: string;
      probabilityLabel: string;
      tier: SeismicRiskTier;
      source: string;
    }
  | { available: false; reason: string; source: string };

// Two real Statistics Canada statistics, not one number pretending to cover
// both angles. `severityIndex` (table 35-10-0026) is, despite the name,
// already "a weighted volume measure of crime" per StatCan's own methodology
// docs — count of each offence type × a severity weight, summed and
// per-capita normalized (national 2006 baseline = 100). It already reflects
// frequency, just blended with severity into one number. `ratePer100k`
// (table 35-10-0177, "Total, all violations") is the plain, unweighted
// incident rate — for when the blended figure alone isn't enough to tell
// "lots of minor crime" apart from "a few severe incidents." Only 7 Census
// Metropolitan Areas exist as named geographies in these tables for BC; an
// address outside all of them falls back to the province-wide figures —
// `isProvincialFallback` says when that happened, since a whole-province
// average is much coarser than a metro-area one and the UI needs to say so,
// not blend them. `available: false` means the query itself failed, not "no
// data" — unlike flood, there's always a real number to fall back to for
// anywhere in BC.
export type CrimeResult =
  | {
      available: true;
      severityIndex: number;
      severityIndexPriorValue: number | null;
      ratePer100k: number;
      ratePer100kPriorValue: number | null;
      year: number;
      geographyName: string;
      isProvincialFallback: boolean;
      source: string;
    }
  | { available: false; reason: string; source: string };

// One polygon per BC Census Metropolitan Area this app has crime data for
// (the same 7 named in CrimeResult), each carrying its own Crime Severity
// Index — a province-wide visual companion to the per-property Crime Risk
// Score badge, not tied to any specific address lookup.
export interface CrimeOverlayFeature {
  cmaName: string;
  severityIndex: number;
  year: number;
  geometry: GeoJSONGeometry;
}

// The rest of BC, shaded with the single province-wide CSI figure — the
// same fallback number the per-property connector uses outside the 7 CMAs
// (see CrimeResult.isProvincialFallback). Explicitly labelled as such
// wherever it's shown: unlike the 7 CMA polygons, this is one coarse number
// applied uniformly across the whole rest of the province, not a locally
// measured figure, and collapsing that distinction would misrepresent
// granularity that doesn't exist in the underlying data (same reasoning as
// FloodResult's studied-areas-only design). `geometry` is BC's real
// boundary from StatCan, trimmed to its largest landmasses only (see
// crimeOverlay.ts) — a rendering simplification, not a data one; the number
// itself is unaffected by which small islands got dropped from the outline.
export interface CrimeOverlayProvincial {
  severityIndex: number;
  year: number;
  geometry: GeoJSONGeometry;
}

export type CrimeOverlayResult =
  | {
      available: true;
      features: CrimeOverlayFeature[];
      provincial: CrimeOverlayProvincial | null;
      source: string;
    }
  | { available: false; reason: string; source: string };

// Scoped to 6 municipalities' own open-data GIS services (Vancouver,
// Surrey, Burnaby, Richmond, Coquitlam, Abbotsford) — each city runs its own
// zoning bylaw and its own GIS system, so there's no single provincial
// zoning dataset the way there is for flood or crime. `zoneDescription` is
// only ever a REAL descriptive classification the source itself returns
// (Vancouver and Surrey both do; Burnaby, Richmond, Coquitlam, and
// Abbotsford only expose the bare code) — never guessed or looked up
// against a hand-built code table, since a wrong mapping here is worse than
// no mapping. `available: false` covers both "outside all 6 municipalities"
// and "this municipality's service failed" — the `reason` string always
// says which.
export type ZoningResult =
  | {
      available: true;
      municipality: string;
      zoneCode: string;
      zoneDescription: string | null;
      source: string;
    }
  | { available: false; reason: string; source: string };

// BC Assessment's own assessed value, via the City of Vancouver's open data
// portal — Vancouver only, and only for single-family/non-strata
// properties. A street address alone doesn't identify which unit's
// assessment to show for a strata (condo) building — confirmed live before
// building this: 1200 Alberni St alone has 152 separately-assessed strata
// units, each with a different value. Rather than guess which one, strata
// addresses always come back `available: false`; so does anything outside
// Vancouver, and any address this connector's civic-number/street-name
// parsing (see assessedValue.ts) couldn't confidently match to exactly one
// non-strata folio. `totalValue` is land + improvement combined, the figure
// BC Assessment itself presents as "the" assessed value.
export type AssessedValueResult =
  | {
      available: true;
      totalValue: number;
      landValue: number;
      improvementValue: number;
      assessmentYear: string;
      yearBuilt: string | null;
      source: string;
    }
  | { available: false; reason: string; source: string };

// Our own index, computed from OpenStreetMap — deliberately NOT the Walk
// Score product (that API is free only for personal, non-commercial use;
// this is our own methodology on data that's actually open). Two real OSM
// signals within a fixed radius of the point: real street-to-street
// intersection density, and nearby-amenity count (shops, food, pharmacies,
// banks, parks, transit stops). `available: false` here means the query
// itself failed (Overpass is a shared public service, same reliability
// caveat as Photon/OSRM elsewhere in this app) — there's no "outside
// coverage" case the way there is for flood or zoning, since OSM has at
// least some road/amenity data everywhere in populated BC. NOT part of
// PropertyRiskProfile — fetched separately via GET /api/walkability, since
// it depends on Overpass, a shared public service that's meaningfully
// slower and less reliable than every other connector in this app (see
// routes/walkability.ts for why this can't gate the main property lookup).
export type WalkabilityResult =
  | {
      available: true;
      score: number;
      intersectionCount: number;
      amenityCount: number;
      radiusM: number;
      source: string;
    }
  | { available: false; reason: string; source: string };

export interface NearbySchool {
  name: string;
  type: 'Public' | 'Independent';
  level: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number;
}

// Schools within a fixed straight-line radius of the point — deliberately
// NOT catchment/attendance-zone boundaries and NOT a ranking. Both were
// investigated and dropped: BC has no province-wide open dataset of
// catchment polygons (confirmed against DataBC directly — most of BC's ~60
// school districts publish only static PDF maps, not queryable GIS), and
// the one well-known BC school ranking (Fraser Institute) is copyrighted
// with an explicit no-reproduction clause, not a scrape-around candidate.
// So this connector does the one thing it can do honestly: plot real
// schools near a point, from Statistics Canada's Open Database of
// Educational Facilities, filtered to BC and to K-12-relevant facility
// types (see connectors/schools.ts for which ones, and why StrongStart BC/
// vocational/post-secondary rows are excluded). Always `available: true`:
// this is pre-bundled static data with no external call at request time,
// so there's no real failure mode — an empty `schools` array for a rural
// address is a real, meaningful result, not a coverage gap.
export type SchoolsResult =
  | { available: true; schools: NearbySchool[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

// The source dataset's own VACANCY_IND is a 3-state code ('Y'/'N'/'Unknown'),
// not a boolean — decoded here into a real label rather than collapsed to
// true/false, which would silently misrepresent "this facility hasn't
// reported" as "this facility has no space." See connectors/childcare.ts.
export type ChildcareVacancyStatus = 'Available' | 'None reported' | 'Unknown';

export interface NearbyChildcareCentre {
  name: string;
  serviceType: string;
  address: string;
  phone: string | null;
  website: string | null;
  vacancyStatus: ChildcareVacancyStatus;
  // Whether the facility participates in BC's Child Care Fee Reduction
  // Initiative — a real, meaningful distinction for a parent comparing
  // options, not decoration.
  ccfriAuthorized: boolean;
  lat: number;
  lng: number;
}

// Real, ministry-maintained licensed child care locations near a point —
// same "real amenity near this property" spirit as SchoolsResult, but NOT
// part of PropertyRiskProfile and not bundled as static data like schools
// are. Checked live before deciding this: the BC Data Catalogue's "Child
// Care Map Data" WFS service (same openmaps.gov.bc.ca host the flood
// connector already uses) consistently took 2-3 SECONDS per query — far
// slower than every connector actually in the main fan-out, flood included.
// Fetched separately via GET /api/childcare instead, only when the
// Homeowner view's "Show Nearby Childcare" toggle is actually clicked — same
// reasoning already applied to walkability (Overpass) and nearest-responder
// (OSRM): a slow shared service gets its own on-demand endpoint rather than
// gating every property lookup on its worst-case latency. `available: false`
// means the query itself failed, not "no child care nearby" — an empty
// `centres` array for a rural address is itself a real, meaningful result.
export type ChildcareResult =
  | { available: true; centres: NearbyChildcareCentre[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

export interface NearbyLiquorStore {
  storeNumber: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  phone: string | null;
  lat: number;
  lng: number;
  distanceKm: number;
}

// BC Liquor Store Locations (catalogue.data.gov.bc.ca/dataset/bc-liquor-store-locations)
// — a real, different data shape than either SchoolsResult or ChildcareResult,
// discovered live before building this: the published dataset is a plain
// 201-row CSV with NO coordinates or geometry at all (just STORE #, STORE
// NAME, ADDRESS, CITY, POSTAL CODE, PHONE NUMBER), and unlike childcare,
// there's no companion WFS/geospatial layer for it anywhere on
// openmaps.gov.bc.ca either — checked the full WFS capabilities listing, no
// "LIQUOR" layer exists. Bundling it usably meant geocoding all 201
// addresses once, offline, via this app's own NRCan+Photon geocoder (see
// backend/scripts/geocodeLiquorStores.ts) and committing the enriched result
// as backend/data/bc-liquor-stores.csv — the same "bundle it, no live call"
// shape as SchoolsResult, NOT the "separate on-demand endpoint" shape
// ChildcareResult uses, because once geocoded this is free, static, local
// data with nothing slow left to call per request. Always `available: true`
// for the same reason schools is: pure local lookup, no external call at
// request time, so an empty `stores` array for a rural address is a real
// result, not a coverage gap.
export type LiquorStoresResult =
  | { available: true; stores: NearbyLiquorStore[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

export interface NearbyPermit {
  permitNumber: string;
  address: string;
  typeOfWork: string;
  projectValue: number;
  issueDate: string;
  description: string;
  lat: number;
  lng: number;
}

// Vancouver's own ISSUED building permits, near a point — deliberately NOT
// "active development applications" or "rezoning," the framing the feature
// was requested under. Checked live against Vancouver's full open-data
// catalog (198 datasets): no dataset of pending/in-progress applications
// exists — only this one, of permits already approved and issued. Kept
// anyway, under its own honest name, because it's still a real answer to
// "what's changing near this property": a $2M new-build multiplex permit
// issued last month two doors down is exactly what an agent needs to raise
// in a listing conversation, even though it's retrospective, not predictive.
// `permits` is capped to the highest-`projectValue` matches within the
// window (see connectors/nearbyPermits.ts for the radius/window/cap
// numbers, chosen from live volume checks), then sorted most-recent-first by
// `issueDate` for display — selection and display order are deliberately
// different criteria. `totalCount` is the real, uncapped count, so the UI
// can say "12 of 91 shown," not silently hide scope.
// Scoped to Vancouver only for now, same reason as ZoningResult: this is a
// per-municipality open-data source, not a province-wide one, and only
// Vancouver's has been confirmed live so far.
export type NearbyPermitsResult =
  | {
      available: true;
      municipality: string;
      permits: NearbyPermit[];
      totalCount: number;
      radiusM: number;
      windowYears: number;
      source: string;
    }
  | { available: false; reason: string; source: string };

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  fireHistory: FireHistoryResult;
  seismic: SeismicResult;
  crime: CrimeResult;
  zoning: ZoningResult;
  assessedValue: AssessedValueResult;
  schools: SchoolsResult;
  nearbyPermits: NearbyPermitsResult;
  liquorStores: LiquorStoresResult;
}

export type FirstResponderType = 'POLICE' | 'FIRE' | 'AMBULANCE';

export interface FirstResponderFacility {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

// On-demand, not part of PropertyRiskProfile: unlike the other connectors,
// this one costs a call to a shared public routing service (OSRM), so it
// only runs when a user actually clicks one of the three "nearest ___"
// buttons for a specific property, not on every address lookup.
// `available: false` covers both "no facility of this type in the dataset"
// (shouldn't happen — all three RESP_GRP values exist province-wide) and
// real routing-service failures; see firstResponders.ts for why "nearest" is
// decided by straight-line distance even though the number shown is driving
// distance/time.
export type FirstResponderResult =
  | {
      available: true;
      facility: FirstResponderFacility;
      straightLineKm: number;
      drivingKm: number;
      drivingMinutes: number;
      routeGeometry: GeoJSONGeometry;
      source: string;
    }
  | { available: false; reason: string; source: string };
