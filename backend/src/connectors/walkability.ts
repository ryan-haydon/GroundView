import type { WalkabilityResult } from '../types.js';

// Overpass's official public instance is often the most loaded; a
// community mirror tried first, with the official one as fallback —
// confirmed live both need a descriptive User-Agent (same silent-bot-filter
// pattern as Photon's edge — see autocomplete.ts) and both fail under load
// with either a hang (no response) or a 429/504.
const OVERPASS_MIRRORS = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'];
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

// Confirmed live building this: a single request to either mirror
// transiently 504s or hangs under load often enough that trying each mirror
// only once is a real, avoidable N/A — one retry against the SAME mirror
// (not just moving on to the next) turned a live 504 into a correct result
// on the very next attempt, with identical numbers to a prior successful
// run. Same "shared free public service, retry transient failures" pattern
// already used for NRCan's Geolocator in geocode.ts.
async function queryOverpass<T>(query: string): Promise<T> {
  let lastErr: unknown;
  for (const mirror of OVERPASS_MIRRORS) {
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
  }
  throw lastErr instanceof Error ? lastErr : new Error('All Overpass mirrors failed');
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
function countRealIntersections(elements: OverpassWay[]): number {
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
  const query = `[out:json][timeout:20];
(
  way["highway"~"^(${ROAD_TYPES})$"](around:${RADIUS_M},${lat},${lng});
);
out body;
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
  try {
    const [intersectionCount, amenityCount] = await Promise.all([
      fetchIntersectionCount(lat, lng),
      fetchAmenityCount(lat, lng),
    ]);

    const intersectionScore = Math.min(100, (intersectionCount / INTERSECTION_REFERENCE_MAX) * 100);
    const amenityScore = Math.min(100, (amenityCount / AMENITY_REFERENCE_MAX) * 100);
    const score = Math.round((intersectionScore + amenityScore) / 2);

    return { available: true, score, intersectionCount, amenityCount, radiusM: RADIUS_M, source: SOURCE_LABEL };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Walkability data is unavailable',
      source: SOURCE_LABEL,
    };
  }
}
