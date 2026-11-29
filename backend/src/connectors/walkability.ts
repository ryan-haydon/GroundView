import type { WalkabilityResult } from '../types.js';

// Overpass's official public instance is often the most loaded; a
// community mirror tried first, with the official one as fallback —
// confirmed live both need a descriptive User-Agent (same silent-bot-filter
// pattern as Photon's edge — see autocomplete.ts) and both fail under load
// with either a hang (no response) or a 429/504.
//
// A third mirror (overpass.openstreetmap.fr) was added after both of the
// original two were found down AT THE SAME TIME (kumi.systems hanging with no
// response, overpass-api.de returning 502) — every walkability lookup failed
// for as long as that lasted. Probed other public mirrors live that day:
// openstreetmap.fr answered the same query in under a second; others were
// slow (maps.mail.ru ~7s, z.overpass-api.de ~25s) or also hung. All mirrors
// are raced in parallel (see queryOverpass), so a healthy one wins whenever
// any of them is up.
const OVERPASS_MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 15000;

const SOURCE_LABEL = 'Computed from OpenStreetMap (via Overpass) — our own index, not the Walk Score product';

// ~5 minute walk. Chosen partly for genuine walkability relevance and
// partly for reliability: Overpass's public mirrors are already slow and
// prone to timing out (verified live, repeatedly, building this connector)
// — a wider radius means a heavier query against an already-flaky shared
// service, for a number that would just take longer to compute, not a
// better one.
const RADIUS_M = 400;

const ROAD_TYPES =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';

// Hand-set reference points, not a statistically calibrated model — same
// methodology as fireHistory.ts's thresholds. Verified live: downtown
// Vancouver (Robson St — genuinely one of BC's most walkable areas) scores
// 70 real intersections and 277 qualifying amenities within this radius.
// That real number anchors "100" on each sub-scale below; anything at or
// above it also scores 100, since walkability doesn't keep usefully
// increasing past "about as dense as downtown Vancouver."
const INTERSECTION_REFERENCE_MAX = 70;
const AMENITY_REFERENCE_MAX = 277;

// ~110m grid at BC's latitudes (3 decimal places), smaller than the 400m
// query radius — two addresses in the same cell would return essentially the
// same score anyway, so serving one from cache instead of re-querying
// Overpass is a real speedup, not just an approximation the user would
// notice. 24h TTL: OSM's road/amenity graph doesn't meaningfully change
// minute to minute, and reusing results is also kinder to a shared free
// service that's already under load (see queryOverpass above). In-memory
// only — resets on backend restart, which is fine for a cache whose whole
// point is short-lived reuse within a session of lookups, not durability.
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { result: WalkabilityResult; expiresAt: number }>();

export function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

interface OverpassWay {
  type: 'way';
  id: number;
  nodes: number[];
}

interface OverpassCountElement {
  tags?: { total?: string };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// REAL PERFORMANCE PROBLEM, FOUND AND FIXED: this used to try each mirror in
// sequence (mirror 1, both attempts, THEN mirror 2, both attempts) — up to
// ~61s of dead time if mirror 1 happened to be the slow/loaded one that day,
// even though mirror 2 might have answered in 2s. Confirmed live: a single
// address lookup took 28s because kumi.systems was having a bad afternoon,
// with overpass-api.de never even queried until kumi.systems's retry had
// also failed. Fixed by firing both mirrors AT ONCE and taking whichever
// answers first (`Promise.any`) — worst case is now bounded by the SLOWER of
// the two mirrors, not their sum, and the common case (either mirror healthy)
// resolves as fast as that one mirror can go. Each mirror still gets one
// retry (a transient 504 on the very next attempt against the same mirror
// has been observed live to succeed with identical numbers), same "shared
// free public service, retry transient failures" pattern as NRCan's
// Geolocator in geocode.ts — but now that retry happens in parallel with the
// other mirror's attempts, not after them.
async function queryOverpass<T>(query: string): Promise<T> {
  async function attemptMirror(mirror: string): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(500);
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
        let res: Response;
        try {
          res = await fetch(mirror, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'GroundView-dev/0.1 (local development build)',
            },
            body: 'data=' + encodeURIComponent(query),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeoutId);
        }
        if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
        return (await res.json()) as T;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(`${mirror} failed`);
  }

  try {
    return await Promise.any(OVERPASS_MIRRORS.map(attemptMirror));
  } catch (err) {
    const firstReason = err instanceof AggregateError ? err.errors[0] : err;
    throw firstReason instanceof Error ? firstReason : new Error('All Overpass mirrors failed');
  }
}

/**
 * Counts real street-to-street intersections, not every node two ways
 * happen to share. REAL PROBLEM, FOUND AND FIXED calibrating this: an
 * earlier version counted a node as an "intersection" whenever ANY 2+
 * `highway=*` ways shared it, including footways/paths/steps/cycleways.
 * Tested live against downtown Vancouver: that counted 881 "intersections"
 * within 400m — wildly implausible for a ~0.5 km² area, since sidewalks and
 * footway segments constantly share nodes with roads (at crossings) and
 * with each other (at path junctions) without being a real intersection.
 * Restricting to genuinely drivable road classes (ROAD_TYPES) brought the
 * same query down to 70 — a plausible count for a dense downtown grid.
 */
export function countRealIntersections(elements: OverpassWay[]): number {
  const nodeWayIds = new Map<number, Set<number>>();
  for (const way of elements) {
    for (const nodeId of way.nodes) {
      if (!nodeWayIds.has(nodeId)) nodeWayIds.set(nodeId, new Set());
      nodeWayIds.get(nodeId)!.add(way.id);
    }
  }
  let count = 0;
  for (const wayIds of nodeWayIds.values()) {
    if (wayIds.size >= 2) count++;
  }
  return count;
}

async function fetchIntersectionCount(lat: number, lng: number): Promise<number> {
  // "out skel" (not "out body") for the ways too — the only thing read from
  // them below is `.nodes`, never a tag, so shipping full tag data (street
  // names, surface, lanes, etc.) for every road in a 400m radius was pure
  // wasted transfer/parse time on an already-slow shared service.
  const query = `[out:json][timeout:20];
(
  way["highway"~"^(${ROAD_TYPES})$"](around:${RADIUS_M},${lat},${lng});
);
out skel qt;
>;
out skel qt;`;
  const body = await queryOverpass<{ elements: Array<{ type: string; id: number; nodes?: number[] }> }>(query);
  const ways = body.elements.filter((e): e is OverpassWay => e.type === 'way' && Array.isArray(e.nodes));
  return countRealIntersections(ways);
}

async function fetchAmenityCount(lat: number, lng: number): Promise<number> {
  const query = `[out:json][timeout:20];
(
  node["shop"](around:${RADIUS_M},${lat},${lng});
  node["amenity"~"^(restaurant|cafe|fast_food|bar|pharmacy|bank|post_office|library)$"](around:${RADIUS_M},${lat},${lng});
  node["leisure"~"^(park|fitness_centre)$"](around:${RADIUS_M},${lat},${lng});
  node["highway"="bus_stop"](around:${RADIUS_M},${lat},${lng});
);
out count;`;
  const body = await queryOverpass<{ elements: OverpassCountElement[] }>(query);
  const total = body.elements[0]?.tags?.total;
  return total ? Number(total) : 0;
}

// Both sub-scores cap at 100 independently before averaging — a property
// past the reference max on one signal (e.g. very high amenity density but
// an average intersection count) shouldn't have that lone signal drag the
// blended score past 100 for the other, nor let one signal's excess make up
// for the other's shortfall beyond what a straight average already does.
export function computeWalkabilityScore(intersectionCount: number, amenityCount: number): number {
  const intersectionScore = Math.min(100, (intersectionCount / INTERSECTION_REFERENCE_MAX) * 100);
  const amenityScore = Math.min(100, (amenityCount / AMENITY_REFERENCE_MAX) * 100);
  return Math.round((intersectionScore + amenityScore) / 2);
}

/**
 * Our own Walkability Index for a point — computed from two real OSM
 * signals (real-intersection density + nearby-amenity count), blended into
 * a single 0-100 score. Deliberately never called "Walk Score" anywhere in
 * this app: that's Redfin/Walk Score's own product and methodology, free
 * only for personal non-commercial use — this is ours, on data that's
 * actually open, per the design brief's explicit instruction to drop the
 * branded product and compute an equivalent from OSM instead.
 */
export async function checkWalkability(lat: number, lng: number): Promise<WalkabilityResult> {
  const key = cacheKey(lat, lng);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  try {
    const [intersectionCount, amenityCount] = await Promise.all([
      fetchIntersectionCount(lat, lng),
      fetchAmenityCount(lat, lng),
    ]);

    const score = computeWalkabilityScore(intersectionCount, amenityCount);

    const result: WalkabilityResult = {
      available: true,
      score,
      intersectionCount,
      amenityCount,
      radiusM: RADIUS_M,
      source: SOURCE_LABEL,
    };
    // Only successes are cached — a transient Overpass failure should be
    // free to succeed on the user's very next retry, not get stuck serving
    // a cached N/A for 24h.
    cache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Walkability data is unavailable',
      source: SOURCE_LABEL,
    };
  }
}
