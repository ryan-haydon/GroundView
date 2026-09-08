import type { AssessedValueResult } from '../types.js';

// Shared across every municipality below — confirmed live against real
// records in both Vancouver's and Victoria's datasets, which use the same
// abbreviation convention (AVENUE -> AVE, STREET -> ST, etc.).
const STREET_TYPE_ABBREVIATIONS: Record<string, string> = {
  STREET: 'ST',
  AVENUE: 'AVE',
  DRIVE: 'DR',
  BOULEVARD: 'BLVD',
  ROAD: 'RD',
  PLACE: 'PL',
  CRESCENT: 'CRES',
  LANE: 'LN',
  COURT: 'CT',
  TERRACE: 'TER',
  HIGHWAY: 'HWY',
  PARKWAY: 'PKY',
  SQUARE: 'SQ',
  CLOSE: 'CLOSE',
  MEWS: 'MEWS',
};

const DIRECTIONS: Record<string, string> = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W' };

/**
 * Extracts a civic number and a municipality's own street-name spelling
 * from the user's RAW typed address (GeocodeResult.query) — never from
 * matchedName, which NRCan's Geolocator normalizes to a street-level
 * "INTERPOLATED_CENTROID" that drops the civic number entirely (confirmed
 * live: geocoding "800 Robson St, Vancouver, BC" returns matchedName
 * "Robson Street, Vancouver, British Columbia" — no "800", because NRCan
 * has no house-number-level geocode for this address at all, only a
 * street-centroid one).
 *
 * Best-effort normalization to each city's own convention: a leading or
 * trailing direction word becomes a single trailing letter ("West 61st
 * Avenue" -> "61ST AVE W", matching Vancouver's own "61ST AVE W"), and
 * common street-type words are abbreviated (AVENUE -> AVE, STREET -> ST).
 * Verified live against real records from both municipalities below — not
 * exhaustive. An address that doesn't normalize to an exact match against
 * the dataset's own spelling returns available:false rather than falling
 * back to a fuzzy `like` match that could silently return a different street.
 */
export function parseCivicAndStreet(rawQuery: string): { civicNumber: string; streetName: string } | null {
  const firstSegment = rawQuery.split(',')[0]?.trim() ?? '';
  const match = firstSegment.match(/^(\d+)\s+(.+)$/);
  if (!match) return null;
  const civicNumber = match[1];

  const words = match[2].toUpperCase().trim().split(/\s+/);
  if (DIRECTIONS[words[0]]) {
    const dir = DIRECTIONS[words.shift() as string];
    words.push(dir);
  }
  const streetName = words.map((w) => DIRECTIONS[w] ?? STREET_TYPE_ABBREVIATIONS[w] ?? w).join(' ');

  return { civicNumber, streetName };
}

function sqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const VANCOUVER_DATASET_URL = 'https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/property-tax-report/records';
const VANCOUVER_SOURCE_LABEL = 'City of Vancouver Open Data Portal — "Property tax report" (BC Assessment via the City)';

interface VancouverRecord {
  current_land_value: number | null;
  current_improvement_value: number | null;
  tax_assessment_year: string | null;
  year_built: string | null;
  report_year: string;
}

/**
 * Assessed value for Vancouver single-family/non-strata properties only —
 * see AssessedValueResult in types.ts for why strata addresses are
 * deliberately excluded rather than left to guess. `to_civic_number` (not
 * `from_civic_number`) is the field that reliably holds the real civic
 * street number — confirmed live against the dataset's own field
 * descriptions being wrong for this: `from_civic_number` is null on every
 * single-family record checked, and holds the unit number (not the street
 * number) on most strata records. Matches on the MOST RECENT report_year
 * found for that civic number + street, and requires exactly one folio at
 * that year before returning a value — more than one (a subdivided or
 * multi-parcel address) is treated the same as zero: never guess which one.
 *
 * A REAL SURPRISE FOUND VERIFYING THIS LIVE, not a bug: "800 Robson St" has
 * BOTH a non-strata LAND folio (a $12.8M-land/$248k-improvement parcel —
 * reads like a surface parking lot, real pattern for a downtown
 * development site) AND a STRATA folio whose own `from_civic_number` is
 * also "800" (the tower's condo units, correctly excluded). Both are real
 * records at the same nominal civic number for two different physical
 * parcels — downtown Vancouver's civic numbering isn't always 1:1 with
 * "one building." This dataset has no parcel geometry to disambiguate
 * further, so the uniqueness check below is what this connector actually
 * relies on for safety, not an assumption that a civic number maps to
 * exactly one lot.
 */
async function lookupVancouver(rawQuery: string): Promise<AssessedValueResult> {
  const parsed = parseCivicAndStreet(rawQuery);
  if (!parsed) {
    return {
      available: false,
      reason: 'Could not identify a civic number and street name from the searched address',
      source: VANCOUVER_SOURCE_LABEL,
    };
  }

  const url = new URL(VANCOUVER_DATASET_URL);
  url.searchParams.set(
    'where',
    `to_civic_number=${sqlStringLiteral(parsed.civicNumber)} AND street_name=${sqlStringLiteral(parsed.streetName)} AND legal_type!='STRATA'`,
  );
  url.searchParams.set('order_by', 'report_year desc');
  url.searchParams.set('limit', '10');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'City of Vancouver Open Data service is unreachable', source: VANCOUVER_SOURCE_LABEL };
  }
  if (!res.ok) {
    return {
      available: false,
      reason: `City of Vancouver Open Data service returned ${res.status}`,
      source: VANCOUVER_SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as { results?: VancouverRecord[] };
  const records = body.results ?? [];
  if (records.length === 0) {
    return {
      available: false,
      reason: `No non-strata assessment record found for ${parsed.civicNumber} ${parsed.streetName}`,
      source: VANCOUVER_SOURCE_LABEL,
    };
  }

  const latestYear = records[0].report_year;
  const latestYearRecords = records.filter((r) => r.report_year === latestYear);
  if (latestYearRecords.length !== 1) {
    return {
      available: false,
      reason: `${latestYearRecords.length} separate assessment records found for this address — can't identify a single property`,
      source: VANCOUVER_SOURCE_LABEL,
    };
  }

  const record = latestYearRecords[0];
  const landValue = record.current_land_value ?? 0;
  const improvementValue = record.current_improvement_value ?? 0;
  if (!record.tax_assessment_year || (landValue === 0 && improvementValue === 0)) {
    return {
      available: false,
      reason: 'This property has not yet been assessed (e.g. new construction or a recent subdivision)',
      source: VANCOUVER_SOURCE_LABEL,
    };
  }

  return {
    available: true,
    totalValue: landValue + improvementValue,
    landValue,
    improvementValue,
    assessmentYear: record.tax_assessment_year,
    yearBuilt: record.year_built,
    source: VANCOUVER_SOURCE_LABEL,
  };
}

const VICTORIA_DATASET_URL =
  'https://services.arcgis.com/EHSKalEvBxdO9ljW/arcgis/rest/services/Property_Assessment_Report_2026/FeatureServer/0/query';
const VICTORIA_SOURCE_LABEL =
  'City of Victoria Open Data Portal — "Property Assessment Report 2026" (BC Assessment via the City)';

interface VictoriaRecord {
  FOLIO: number;
  land_net: number | null;
  impr_net: number | null;
  taxyear: number;
}

/**
 * Assessed value for Victoria single-family/non-strata properties only —
 * same reasoning as Vancouver above. Unlike Vancouver's dataset, Victoria's
 * HOUSE/STREET/UNIT fields are cleanly separated (confirmed live: `UNIT` is
 * null on every non-strata record checked, populated on every strata one),
 * so no from/to-civic-number guesswork is needed here — `LEGAL_TYPE<>'STRATA'`
 * alone is a reliable filter.
 *
 * TWO REAL THINGS FOUND VERIFYING THIS LIVE, both handled, neither a reason
 * to guess: (1) every record exists TWICE, once with `assess_type='GENERAL'`
 * and once `'SCHOOL'`, with identical values — confirmed live (33,698 of
 * each, a perfect 1:1 split) — so every query filters to `GENERAL` only, or
 * every value would be silently doubled. (2) a single folio can legitimately
 * have MULTIPLE rows — one per BC Assessment property class — for a
 * split-classified property (confirmed live: 1601 Douglas St has separate
 * Residential and Business rows sharing one FOLIO, with different land/
 * improvement splits for each class portion of the same physical parcel).
 * Multiple rows sharing one FOLIO are summed together as the property's
 * total value; multiple DIFFERENT folios at the same civic number/street
 * (a genuine multi-parcel address, same risk as Vancouver's "800 Robson St")
 * are treated as ambiguous and never guessed between.
 */
async function lookupVictoria(rawQuery: string): Promise<AssessedValueResult> {
  const parsed = parseCivicAndStreet(rawQuery);
  if (!parsed || !/^\d+$/.test(parsed.civicNumber)) {
    return {
      available: false,
      reason: 'Could not identify a civic number and street name from the searched address',
      source: VICTORIA_SOURCE_LABEL,
    };
  }

  const url = new URL(VICTORIA_DATASET_URL);
  url.searchParams.set(
    'where',
    `HOUSE=${Number(parsed.civicNumber)} AND STREET=${sqlStringLiteral(parsed.streetName)} AND LEGAL_TYPE<>'STRATA' AND assess_type='GENERAL'`,
  );
  url.searchParams.set('outFields', 'FOLIO,land_net,impr_net,taxyear');
  url.searchParams.set('f', 'json');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'City of Victoria Open Data service is unreachable', source: VICTORIA_SOURCE_LABEL };
  }
  if (!res.ok) {
    return {
      available: false,
      reason: `City of Victoria Open Data service returned ${res.status}`,
      source: VICTORIA_SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as { features?: Array<{ attributes: VictoriaRecord }>; error?: { message: string } };
  if (body.error) {
    return { available: false, reason: body.error.message, source: VICTORIA_SOURCE_LABEL };
  }
  const rows = (body.features ?? []).map((f) => f.attributes);
  if (rows.length === 0) {
    return {
      available: false,
      reason: `No non-strata assessment record found for ${parsed.civicNumber} ${parsed.streetName}`,
      source: VICTORIA_SOURCE_LABEL,
    };
  }

  const folios = new Set(rows.map((r) => r.FOLIO));
  if (folios.size !== 1) {
    return {
      available: false,
      reason: `${folios.size} separate assessment folios found for this address — can't identify a single property`,
      source: VICTORIA_SOURCE_LABEL,
    };
  }

  let landValue = 0;
  let improvementValue = 0;
  for (const r of rows) {
    landValue += r.land_net ?? 0;
    improvementValue += r.impr_net ?? 0;
  }

  if (landValue === 0 && improvementValue === 0) {
    return {
      available: false,
      reason: 'This property has not yet been assessed (e.g. new construction or a recent subdivision)',
      source: VICTORIA_SOURCE_LABEL,
    };
  }

  return {
    available: true,
    totalValue: landValue + improvementValue,
    landValue,
    improvementValue,
    assessmentYear: String(rows[0].taxyear),
    yearBuilt: null, // Not provided by this dataset, unlike Vancouver's.
    source: VICTORIA_SOURCE_LABEL,
  };
}

const SURREY_DATASET_URL =
  'https://services5.arcgis.com/YRpe0VKTJytZSSIB/arcgis/rest/services/property%20detail%20list/FeatureServer/0/query';
const SURREY_SOURCE_LABEL = 'City of Surrey Open Data Portal — "Property Detail List" (BC Assessment via the City)';

interface SurreyRecord {
  GROSS_LAND: number | null;
  GROSS_IMPROVEMENTS: number | null;
  GROSS_ASSESSMENT: number | null;
}

/**
 * Assessed value for Surrey single-family/non-strata properties only — same
 * reasoning as Vancouver and Victoria above. Surrey's HOUSE/STREET/UNIT
 * fields are as cleanly separated as Victoria's (`UNIT` populated only on
 * strata records, confirmed live), and `LOT_TYPE` has exactly 3 real values
 * checked live — `Standard Lot`, `Standard Strata`, `Bareland Strata` — so
 * this matches on the allow-list value `Standard Lot` rather than trying to
 * exclude every strata spelling. No GENERAL/SCHOOL-style row duplication
 * like Victoria's dataset (confirmed live: a single-family HOUSE+STREET
 * match returns exactly one row), so no folio-grouping/summing needed here.
 *
 * ONE REAL QUIRK FOUND LIVE: `STREET` values are mixed-case as typed by the
 * City ("170A St", "Woodcrest Pl"), not all-caps like Vancouver/Victoria's
 * — this dataset's SQL backend supports `UPPER()` in `where` clauses
 * (confirmed live), so matching compares `UPPER(STREET)` against this
 * connector's already-uppercased normalized street name instead of
 * requiring an exact-case match.
 *
 * This dataset has no per-record assessment year field (unlike Vancouver's
 * `tax_assessment_year`/Victoria's `taxyear`) — its own title, "current
 * year 2026," is the only source for it, hardcoded below. Revisit this
 * (and the dataset URL, if Surrey publishes a new one per year the way
 * Victoria does) when 2026 rolls over.
 */
async function lookupSurrey(rawQuery: string): Promise<AssessedValueResult> {
  const parsed = parseCivicAndStreet(rawQuery);
  if (!parsed || !/^\d+$/.test(parsed.civicNumber)) {
    return {
      available: false,
      reason: 'Could not identify a civic number and street name from the searched address',
      source: SURREY_SOURCE_LABEL,
    };
  }

  const url = new URL(SURREY_DATASET_URL);
  url.searchParams.set(
    'where',
    `HOUSE=${Number(parsed.civicNumber)} AND UPPER(STREET)=${sqlStringLiteral(parsed.streetName)} AND LOT_TYPE='Standard Lot'`,
  );
  url.searchParams.set('outFields', 'GROSS_LAND,GROSS_IMPROVEMENTS,GROSS_ASSESSMENT');
  url.searchParams.set('f', 'json');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'City of Surrey Open Data service is unreachable', source: SURREY_SOURCE_LABEL };
  }
  if (!res.ok) {
    return {
      available: false,
      reason: `City of Surrey Open Data service returned ${res.status}`,
      source: SURREY_SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as { features?: Array<{ attributes: SurreyRecord }>; error?: { message: string } };
  if (body.error) {
    return { available: false, reason: body.error.message, source: SURREY_SOURCE_LABEL };
  }
  const rows = (body.features ?? []).map((f) => f.attributes);
  if (rows.length === 0) {
    return {
      available: false,
      reason: `No non-strata assessment record found for ${parsed.civicNumber} ${parsed.streetName}`,
      source: SURREY_SOURCE_LABEL,
    };
  }
  if (rows.length !== 1) {
    return {
      available: false,
      reason: `${rows.length} separate assessment records found for this address — can't identify a single property`,
      source: SURREY_SOURCE_LABEL,
    };
  }

  const record = rows[0];
  const landValue = record.GROSS_LAND ?? 0;
  const improvementValue = record.GROSS_IMPROVEMENTS ?? 0;
  const totalValue = record.GROSS_ASSESSMENT ?? landValue + improvementValue;
  if (totalValue === 0) {
    return {
      available: false,
      reason: 'This property has not yet been assessed (e.g. new construction or a recent subdivision)',
      source: SURREY_SOURCE_LABEL,
    };
  }

  return {
    available: true,
    totalValue,
    landValue,
    improvementValue,
    assessmentYear: '2026',
    yearBuilt: null, // Not provided by this dataset.
    source: SURREY_SOURCE_LABEL,
  };
}

interface Municipality {
  name: string;
  matches: (matchedName: string) => boolean;
  lookup: (rawQuery: string) => Promise<AssessedValueResult>;
}

// Exported so matches() and parseCivicAndStreet() above can be tested
// directly, without a live query.
export const MUNICIPALITIES: Municipality[] = [
  {
    name: 'Vancouver',
    matches: (n) => /vancouver/i.test(n) && !/north vancouver|west vancouver/i.test(n),
    lookup: lookupVancouver,
  },
  {
    name: 'Victoria',
    matches: (n) => /victoria/i.test(n),
    lookup: lookupVictoria,
  },
  {
    name: 'Surrey',
    matches: (n) => /surrey/i.test(n),
    lookup: lookupSurrey,
  },
];

const OUT_OF_SCOPE_SOURCE_LABEL = 'Municipal open-data portals (Vancouver, Victoria, Surrey)';

/**
 * Assessed value, scoped to municipalities that publish their own
 * BC-Assessment-sourced open data with clean enough address fields to match
 * against — currently Vancouver, Victoria, and Surrey. Which municipality to
 * try is decided from the geocoder's own matchedName, same dispatch pattern
 * as zoning.ts. An address outside all of them returns available:false
 * immediately, no external calls made.
 */
export async function checkAssessedValue(query: string, matchedName: string): Promise<AssessedValueResult> {
  const municipality = MUNICIPALITIES.find((m) => m.matches(matchedName));
  if (!municipality) {
    return {
      available: false,
      reason: 'Assessed value data is only available for Vancouver, Victoria, and Surrey',
      source: OUT_OF_SCOPE_SOURCE_LABEL,
    };
  }

  try {
    return await municipality.lookup(query);
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : `${municipality.name}'s assessment service is unavailable`,
      source: OUT_OF_SCOPE_SOURCE_LABEL,
    };
  }
}
