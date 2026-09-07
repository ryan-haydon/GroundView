const PHOTON_BASE = 'https://photon.komoot.io/api/';

// Rough bounding box for BC — biases/restricts results to the province this
// product currently serves. Not a precise boundary, just good enough to
// keep "212 Sumac" from returning matches in Ontario or Argentina.
const BC_BBOX = '-139.06,48.30,-114.03,60.00';

export interface AddressSuggestion {
  label: string;
}

interface PhotonFeature {
  properties: {
    housenumber?: string;
    street?: string;
    city?: string;
    state?: string;
    countrycode?: string;
  };
}

/**
 * Address typeahead via Photon — a purpose-built OSM autocomplete API,
 * deliberately NOT the same service used for the authoritative geocode
 * elsewhere in this app (NRCan's Geolocator).
 *
 * Verified live before building this: NRCan's Geolocator does not do
 * prefix matching on a house-number-led query — "212 Sumac" returns
 * irrelevant results scattered across the country (a lake in Quebec, an
 * intersection in Penticton). Photon does real prefix matching and its
 * `bbox` param scopes results to BC. Some Photon results have no
 * housenumber/street at all (locality/postcode-level matches) — filtered
 * out here, since a bare "Langley Township, British Columbia" isn't a
 * useful suggestion when searching for one property.
 *
 * These suggestions are for display only. Selecting one re-runs the normal
 * /api/property lookup against the suggestion's address text rather than
 * trusting Photon's own coordinates — one authoritative geocode source in
 * this app, not two silently different ones depending on how the user
 * got there.
 *
 * Photon's public instance (photon.komoot.io) is a shared demo service,
 * same caveat as the OSM raster tiles already in use: fine for
 * development, not for production load without a self-hosted instance or
 * a paid provider.
 */
export async function suggestAddresses(query: string): Promise<AddressSuggestion[]> {
  if (query.trim().length < 3) return [];

  const url = new URL(PHOTON_BASE);
  url.searchParams.set('q', query);
  url.searchParams.set('lang', 'en');
  url.searchParams.set('limit', '6');
  url.searchParams.set('bbox', BC_BBOX);

  // Node's default fetch User-Agent gets a 503 from Photon's edge — curl and
  // a browser both work fine with no special headers, so this isn't a real
  // API key requirement, just a generic-bot filter. Verified live: adding
  // any descriptive User-Agent resolves it.
  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'GroundView-dev/0.1 (local development build)' },
  });
  if (!res.ok) return [];

  const body = (await res.json()) as { features: PhotonFeature[] };
  const seen = new Set<string>();
  const suggestions: AddressSuggestion[] = [];

  for (const f of body.features ?? []) {
    const p = f.properties;
    if (p.countrycode !== 'CA' || !p.housenumber || !p.street) continue;

    const label = [`${p.housenumber} ${p.street}`, p.city, p.state].filter(Boolean).join(', ');
    if (seen.has(label)) continue;
    seen.add(label);
    suggestions.push({ label });
  }

  return suggestions;
}
