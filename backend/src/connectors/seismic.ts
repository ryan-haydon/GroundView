import type { SeismicResult, SeismicRiskTier } from '../types.js';

const GRAPHQL_URL = 'https://www.earthquakescanada.nrcan.gc.ca/api/canshm/graphql';
const SOURCE_LABEL = '2020 National Building Code of Canada Seismic Hazard Tool (NRCan) — CanadaSHM6 model';

// Site Class C (NBCC's long-standing generic "firm ground" reference — this
// app has no data on any specific property's real soil) at the code's own
// primary design probability: 2% chance of exceedance in 50 years (roughly
// a 1-in-2475-year event). Confirmed live via the documented example query
// in Kolaj, Halchuk & Adams (2023), "2020 National Building Code of Canada
// Seismic Hazard Tool" (CCEE-PCEE 2023) before building this connector.
const SITE_CLASS = 'C';
const POE50 = 2.0;
const PROBABILITY_LABEL = '2% in 50 years';

// Hand-set thresholds, checked against real BC examples — same methodology
// as fireHistory.ts's tiers, not a statistically calibrated risk model.
// Live-verified PGA(g) at Site Class C, 2%/50yr: Prince George 0.06,
// Cranbrook 0.09, Kelowna 0.09, Kamloops 0.09, Fort St John 0.10, Prince
// Rupert 0.15 (BC Interior/North, far from the subduction zone) vs.
// Chilliwack 0.32 (Fraser Valley) vs. Vancouver 0.47, Nanaimo 0.57 (both
// near the Cascadia subduction zone) vs. Victoria 0.81, Tofino 0.76 (BC's
// highest-hazard cities — closest to the subduction zone and the
// newly-modelled Leech River fault).
const TIER_THRESHOLDS: Array<{ maxPga: number; tier: SeismicRiskTier }> = [
  { maxPga: 0.15, tier: 'Low' },
  { maxPga: 0.35, tier: 'Moderate' },
  { maxPga: 0.65, tier: 'Elevated' },
];

export function tierFor(pga: number): SeismicRiskTier {
  for (const { maxPga, tier } of TIER_THRESHOLDS) {
    if (pga <= maxPga) return tier;
  }
  return 'High';
}

interface GraphQLResponse {
  data?: { NBC2020?: { site?: Array<{ pga: number }> | null } | null };
  errors?: Array<{ message: string }>;
}

/**
 * Peak ground acceleration from NRCan's live NBCC 2020 Seismic Hazard Tool
 * — the same government-maintained model structural engineers use for real
 * building design under the current building code, queried via its public
 * GraphQL API (https://www.earthquakescanada.nrcan.gc.ca/api/canshm/graphql).
 * Unlike Overpass or OSRM elsewhere in this app, this is a dedicated
 * government service, not a shared community demo instance — verified live
 * to respond in well under a second, so (unlike walkability) it's safe to
 * include in the main /api/property fan-out rather than needing its own
 * separate endpoint.
 */
export async function checkSeismic(lat: number, lng: number): Promise<SeismicResult> {
  const query = `query{ NBC2020(latitude: ${lat}, longitude: ${lng}){ site: siteDesignationsXs(siteClass: ${SITE_CLASS}, poe50: [${POE50}]){ pga } } }`;

  let res: Response;
  try {
    res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'GroundView-dev/0.1 (local development build)',
      },
      body: JSON.stringify({ query }),
    });
  } catch {
    return { available: false, reason: 'Seismic Hazard Tool is unreachable', source: SOURCE_LABEL };
  }

  if (!res.ok) {
    return { available: false, reason: `Seismic Hazard Tool returned ${res.status}`, source: SOURCE_LABEL };
  }

  const body = (await res.json()) as GraphQLResponse;
  const pga = body.data?.NBC2020?.site?.[0]?.pga;

  // A location outside the model's coordinate bounds (lat 42-90, lon -141
  // to -45 — confirmed live, doesn't happen for any real BC address) comes
  // back as `{"data":{"NBC2020":null}}` with no `errors` array; a malformed
  // query comes back as an `errors` array with no `data`. Checked both live.
  if (pga == null) {
    const message = body.errors?.[0]?.message ?? 'No seismic hazard value returned for this location';
    return { available: false, reason: message, source: SOURCE_LABEL };
  }

  return {
    available: true,
    pga,
    siteClass: SITE_CLASS,
    probabilityLabel: PROBABILITY_LABEL,
    tier: tierFor(pga),
    source: SOURCE_LABEL,
  };
}
