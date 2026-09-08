import type { AssessedValueResult } from '../types.js';

const DATASET_URL = 'https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/property-tax-report/records';
const SOURCE_LABEL = 'City of Vancouver Open Data Portal — "Property tax report" (BC Assessment via the City)';

// Vancouver's own street-type abbreviations, confirmed live against real
// records (e.g. "4521 JAMES ST", "341 KING EDWARD AVE E") — full words as a
// user would type them, mapped to the City's convention.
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
};

const DIRECTIONS: Record<string, string> = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W' };

/**
 * Extracts a civic number and Vancouver's own street-name spelling from the
 * user's RAW typed address (GeocodeResult.query) — never from matchedName,
 * which NRCan's Geolocator normalizes to a street-level
 * "INTERPOLATED_CENTROID" that drops the civic number entirely (confirmed
 * live: geocoding "800 Robson St, Vancouver, BC" returns matchedName
 * "Robson Street, Vancouver, British Columbia" — no "800", because NRCan
 * has no house-number-level geocode for this address at all, only a
 * street-centroid one).
 *
 * Best-effort normalization to the City's own convention: a leading or
 * trailing direction word becomes a single trailing letter ("West 61st
 * Avenue" -> "61ST AVE W", matching the dataset's own "61ST AVE W"), and
 * common street-type words are abbreviated (AVENUE -> AVE, STREET -> ST).
 * Verified live against several real records — not exhaustive. An address
 * that doesn't normalize to an exact match against the dataset's own
 * spelling returns available:false rather than falling back to a fuzzy
 * `like` match that could silently return a different street.
 */
function parseVancouverCivicAndStreet(rawQuery: string): { civicNumber: string; streetName: string } | null {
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

function odsStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

interface RawRecord {
  legal_type: string;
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
 * further, so the uniqueness check above is what this connector actually
 * relies on for safety, not an assumption that a civic number maps to
 * exactly one lot.
 */
export async function checkAssessedValue(query: string, matchedName: string): Promise<AssessedValueResult> {
  if (!/vancouver/i.test(matchedName) || /north vancouver|west vancouver/i.test(matchedName)) {
    return {
      available: false,
      reason: 'Assessed value data is only available for the City of Vancouver',
      source: SOURCE_LABEL,
    };
  }

  const parsed = parseVancouverCivicAndStreet(query);
  if (!parsed) {
    return {
      available: false,
      reason: 'Could not identify a civic number and street name from the searched address',
      source: SOURCE_LABEL,
    };
  }

  const url = new URL(DATASET_URL);
  url.searchParams.set(
    'where',
    `to_civic_number=${odsStringLiteral(parsed.civicNumber)} AND street_name=${odsStringLiteral(parsed.streetName)} AND legal_type!='STRATA'`,
  );
  url.searchParams.set('order_by', 'report_year desc');
  url.searchParams.set('limit', '10');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'City of Vancouver Open Data service is unreachable', source: SOURCE_LABEL };
  }
  if (!res.ok) {
    return {
      available: false,
      reason: `City of Vancouver Open Data service returned ${res.status}`,
      source: SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as { results?: RawRecord[] };
  const records = body.results ?? [];
  if (records.length === 0) {
    return {
      available: false,
      reason: `No non-strata assessment record found for ${parsed.civicNumber} ${parsed.streetName}`,
      source: SOURCE_LABEL,
    };
  }

  const latestYear = records[0].report_year;
  const latestYearRecords = records.filter((r) => r.report_year === latestYear);
  if (latestYearRecords.length !== 1) {
    return {
      available: false,
      reason: `${latestYearRecords.length} separate assessment records found for this address — can't identify a single property`,
      source: SOURCE_LABEL,
    };
  }

  const record = latestYearRecords[0];
  const landValue = record.current_land_value ?? 0;
  const improvementValue = record.current_improvement_value ?? 0;
  if (!record.tax_assessment_year || (landValue === 0 && improvementValue === 0)) {
    return {
      available: false,
      reason: 'This property has not yet been assessed (e.g. new construction or a recent subdivision)',
      source: SOURCE_LABEL,
    };
  }

  return {
    available: true,
    totalValue: landValue + improvementValue,
    landValue,
    improvementValue,
    assessmentYear: record.tax_assessment_year,
    yearBuilt: record.year_built,
    source: SOURCE_LABEL,
  };
}
