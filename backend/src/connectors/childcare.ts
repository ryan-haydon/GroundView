import type { ChildcareResult, ChildcareVacancyStatus, NearbyChildcareCentre } from '../types.js';

const CHILDCARE_WFS_BASE =
  'https://openmaps.gov.bc.ca/geo/pub/WHSE_IMAGERY_AND_BASE_MAPS.GSR_CHILD_CARE_PROVIDERS_SVW/ows';
const TYPE_NAME = 'pub:WHSE_IMAGERY_AND_BASE_MAPS.GSR_CHILD_CARE_PROVIDERS_SVW';
const SOURCE_LABEL = '"Child Care Map Data" — BC Data Catalogue / Ministry of Children and Family Development';

// Same 3km radius as schools.ts's RADIUS_KM, per explicit request to keep it
// consistent between the two "Nearby Amenities" toggles.
const RADIUS_KM = 3;

// Confirmed live via this layer's own DescribeFeatureType response: the
// geometry field here is `SHAPE`, not `GEOMETRY` (flood.ts's field name on
// the same WFS host) — a first attempt using GEOMETRY got back a real
// InvalidParameterValue error from the service, not a silent empty result.
// LATITUDE/LONGITUDE are also present as plain decimal properties, so this
// connector reads those directly instead of parsing the returned geometry.
interface RawChildcareRecord {
  OCCUPANT_NAME: string;
  SERVICE_TYPE_DESC: string | null;
  DESC_FULL_ADDRESS: string | null;
  CONTACT_PHONE: string | null;
  WEBSITE_URL: string | null;
  VACANCY_IND: string | null;
  IS_CCFRI_AUTH_IND: string | null;
  LATITUDE: number | null;
  LONGITUDE: number | null;
}

// The source's own VACANCY_IND, decoded — confirmed live across a real
// sample (133 records near a residential test point) that its actual value
// domain is 3 states, not 2: 'Y', 'N', and 'Unknown' (facilities that
// haven't reported a vacancy status at all). Collapsing 'Unknown' into
// either "available" or "none" would misrepresent a real gap in the source
// data as a definite answer.
export function decodeVacancyStatus(raw: string | null): ChildcareVacancyStatus {
  if (raw === 'Y') return 'Available';
  if (raw === 'N') return 'None reported';
  return 'Unknown';
}

// The source stores phone numbers as bare digits ("7782370035") — shown
// as-is in a popup that reads like a database dump. Only reformats the
// unambiguous case (exactly 10 digits, optionally with a leading 1); anything
// else is returned untouched rather than guessed at.
export function formatPhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return raw.trim();
  return `${ten.slice(0, 3)}-${ten.slice(3, 6)}-${ten.slice(6)}`;
}

// The source's full-address field is ALL CAPS with an unspaced postal code
// ("3236 13TH AVE W, VANCOUVER, V6K2V5"). Word-cases it for display and
// re-spaces a Canadian postal code; changes presentation only, never which
// address it is.
export function tidyAddress(raw: string | null): string {
  if (!raw) return '';
  return raw
    .split(',')
    .map((part) => part.trim())
    .map((part) => {
      const postal = part.match(/^([A-Za-z]\d[A-Za-z])\s?(\d[A-Za-z]\d)$/);
      if (postal) return `${postal[1]} ${postal[2]}`.toUpperCase();
      return part
        .toLowerCase()
        .split(' ')
        .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
        .join(' ');
    })
    .join(', ');
}

/**
 * Real, ministry-maintained licensed child care locations within RADIUS_KM
 * of a point — BC Data Catalogue's "Child Care Map Data"
 * (https://catalogue.data.gov.bc.ca/dataset/child-care-map-data), served
 * live via the same openmaps.gov.bc.ca WFS host flood.ts already uses.
 * `DWITHIN` is a real geospatial radius predicate (confirmed live), the same
 * class of query as flood.ts's `INTERSECTS` — just a distance test against a
 * point layer instead of a polygon-intersection test.
 *
 * CONFIRMED LIVE, NOT ASSUMED: this specific WFS layer consistently takes
 * 2-3 seconds to respond (measured repeatedly, not a one-off) — much slower
 * than flood.ts's own queries against the same host. See ChildcareResult in
 * types.ts for why this stays a separate on-demand endpoint instead of
 * joining the main property fan-out.
 */
export async function findNearbyChildcare(lat: number, lng: number): Promise<ChildcareResult> {
  const url = new URL(CHILDCARE_WFS_BASE);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeName', TYPE_NAME);
  url.searchParams.set('outputFormat', 'json');
  url.searchParams.set('srsName', 'EPSG:4326');
  url.searchParams.set('cql_filter', `DWITHIN(SHAPE,SRID=4326;POINT(${lng} ${lat}),${RADIUS_KM},kilometers)`);
  url.searchParams.set(
    'propertyName',
    'OCCUPANT_NAME,SERVICE_TYPE_DESC,DESC_FULL_ADDRESS,CONTACT_PHONE,WEBSITE_URL,VACANCY_IND,IS_CCFRI_AUTH_IND,LATITUDE,LONGITUDE',
  );

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'BC child care service is unreachable', source: SOURCE_LABEL };
  }

  if (!res.ok) {
    return { available: false, reason: `BC child care service returned ${res.status}`, source: SOURCE_LABEL };
  }

  const body = (await res.json()) as { features: Array<{ properties: RawChildcareRecord }> };

  const centres: NearbyChildcareCentre[] = body.features
    .filter((f) => f.properties.LATITUDE != null && f.properties.LONGITUDE != null)
    .map((f) => ({
      name: f.properties.OCCUPANT_NAME,
      serviceType: f.properties.SERVICE_TYPE_DESC ?? 'Licensed child care',
      address: tidyAddress(f.properties.DESC_FULL_ADDRESS),
      phone: formatPhone(f.properties.CONTACT_PHONE),
      website: f.properties.WEBSITE_URL,
      vacancyStatus: decodeVacancyStatus(f.properties.VACANCY_IND),
      ccfriAuthorized: f.properties.IS_CCFRI_AUTH_IND === 'Y',
      lat: f.properties.LATITUDE!,
      lng: f.properties.LONGITUDE!,
    }));

  return { available: true, centres, radiusKm: RADIUS_KM, source: SOURCE_LABEL };
}
