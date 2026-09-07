# GroundView

Address in, real BC/federal data connectors, a map that shows what's actually known — and says N/A, honestly, for what isn't.

This is milestone 1 of the MVP: prove the hardest part (real government connectors, with correct handling of missing and unreliable data) works end to end, before building out the full Agent/Homeowner UI from the design brief.

## What's here

- **`backend/`** — Node + TypeScript + Express API.
  - `GET /api/property?address=...` → geocodes the address (NRCan Geolocator API), then fans out in parallel to BC's floodplain dataset and a historical fire frequency/severity score from the National Fire Database.
  - `GET /api/autocomplete?q=...` → address typeahead suggestions (Photon), independent of the geocoder above.
- **`frontend/`** — React + TypeScript + Tailwind + MapLibre GL JS.
  - Address search with a live autocomplete dropdown (debounced, arrow-key navigable) → calls the backend → renders the property on a map, with the floodplain polygon shaded if one exists, plus flood and fire-history badges.
  - A "Show floodplains" toggle renders every BC-designated floodplain visible in the current map view (a WMS overlay, same dataset as the flood connector) — not just the one polygon (if any) matching the searched property, so a user can see nearby floodplains while panning around.
  - Hovering the fire history badge shows a styled card (`InfoTooltip.tsx`, not the browser's native `title` tooltip) explaining the methodology: the threshold table, the specific property's numbers, and which tier they landed in — kept in sync by hand with the thresholds in `fireHistory.ts`.
  - The flood badge is compact ("Flood Plain: Yes/No") with the same hover-card pattern. The "No" state keeps a visually distinct dashed/muted style and its hover card spells out that "No" means *no study on file*, not confirmed flood-free — the badge text alone can't carry that distinction, so the card has to.

All four connectors are **free and keyless** — no API keys, no `.env` file needed for this milestone.

## Data sources (verified live, not guessed)

| Source | Endpoint | Notes |
|---|---|---|
| Geocoding | `https://geolocator.api.geo.ca/` | NRCan Geolocator API. Returns a flat JSON array, not GeoJSON. **Intermittently flaky** — see below. |
| Address typeahead | `https://photon.komoot.io/api/` | A different service than the geocoder above, on purpose — see below. `bbox`-restricted to BC. |
| Flood | `https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows` | WFS 2.0, `outputFormat=json`. Only ~130 polygons exist province-wide — this is a *studied-areas* dataset, not a full-coverage flood-risk layer. |
| Fire history (static) | `https://geoserver.cwfif.nrcan.gc.ca/geoserver/ows`, layer `public:NFDB_point` | WFS 2.0, plain `latitude`/`longitude`/`year`/`size_ha` properties — no geometry reprojection needed. The live version of the National Fire Database; **18,696 records vs. 10,000** in a `FireHistory.csv` extract that prompted this connector, so the live source is used instead of bundling the file. |

**Why autocomplete uses a different service than the geocode itself:** checked NRCan's Geolocator first, since it's already in use — it doesn't do prefix matching on a house-number-led query ("212 Sumac" returns a lake in Quebec and an intersection in Penticton, nothing relevant). Photon does real prefix matching and its `bbox` param scopes results to BC. Selecting a suggestion re-runs the normal `/api/property` lookup against the suggestion's text rather than trusting Photon's coordinates — one authoritative geocode source in the app, not two silently different ones depending on how the user got there. Photon's public instance is a shared demo service, same caveat as the OSM map tiles already in use: fine for development, needs a self-hosted instance or paid provider before real traffic. One more thing worth knowing if you're extending this: Node's default `fetch` User-Agent gets a silent 503 from Photon's edge — `autocomplete.ts` sends an explicit one.

**A daily CWFIS fire-danger-rating connector was built and then removed.** It worked and was verified live, but it's a weather-forecast-style value ("today's fire danger") that isn't relevant to the real estate agent / homeowner audience this product targets — they care whether an area has historically burned, not today's conditions. That connector may be worth reviving for a future underwriter role, where day-of conditions matter more; it isn't here now, deliberately, not because it was broken.

**Why flood returns `available: false` instead of a risk score when there's no match:** the BC dataset only contains polygons where a floodplain study was actually done. An empty result could mean "confirmed not a floodplain" or "never studied" — there's no way to tell them apart from this data alone. The product's stance (see the design brief) is to never guess: no polygon means `N/A`, not "low risk." See the comment block in `backend/src/connectors/flood.ts`.

**Two real bugs in the flood connector, found by building the "show floodplains" toggle and then checking a user-reported discrepancy against it — not by inspection:**

1. **Bounding-box false positives.** The original filter used a plain WFS `bbox` parameter, which matches when the *feature's* bounding box overlaps the query box — not when its actual shape does. Some of these floodplain polygons are long, thin, river-following shapes (one "Okanagan River" polygon has a 57km × 13km bounding box), so a point many km from the actual river could still "match." Caught live: 101 Main Street, Penticton reported `available: true`, but toggling the floodplain overlay on the map showed nothing there — the matched polygon's real shape doesn't come anywhere near it. Fixed by filtering with `INTERSECTS(GEOMETRY, <buffer polygon>)` via CQL instead of `bbox` — true polygon-vs-polygon intersection.
2. **Geocoding precision gap, once the intersection check was actually exact.** After fixing (1), a previously-confirmed match (1531 Central Avenue, Grand Forks) started returning `N/A`. NRCan's Geolocator had resolved that address to a *street centroid* (category `"Street"`), not the house point — about 1.3km from the real location. The search buffer widened from 150m to 500m specifically to absorb this class of geocoding imprecision (verified empirically: 500m was the minimum that caught it, and re-tested against every known non-match to confirm it didn't create new false positives). This is a compensation, not a fix — a long street's centroid could still be further than 500m from a specific house. See the comment block in `flood.ts` for the full trail.

**Fire history is scored differently from flood on purpose:** the National Fire Database attempts nationwide historical coverage (with its own stated caveat that completeness varies by era/agency), unlike the flood dataset's studied-areas-only design — so `fireCount: 0` nearby is a real, meaningful result, not a coverage gap, and this connector is `available: true` even when nothing is found. The score itself (`backend/src/connectors/fireHistory.ts`) is a frequency/severity model in the actuarial sense: fire count within 25km since 1970 is frequency, hectares burned is severity, and hectares-burned-per-year is roughly the two combined. The 25km radius and the Low/Moderate/Elevated/High thresholds were validated empirically (Coquitlam ≈ Low, Kamloops ≈ Elevated, Kelowna/West Kelowna ≈ High) but are hand-set, not statistically calibrated — treat them as a documented starting point, not a finished actuarial model.

**The geocoder is unreliable in a way worth knowing about before you debug it as your own bug:** querying the exact same known-good address back to back returned an empty result roughly 2 times out of 5 in testing, with no error or rate-limit response — it just silently returns `[]`, and under rapid repeated requests it also returned real 5xx errors. `geocode.ts` retries up to 3 times with backoff on both failure modes, which brought 8/8 test runs to a real result, but that's a mitigation, not a guarantee. Before this goes near production, evaluate a fallback geocoder rather than trusting retries alone.

## Running it

Requires Node 18+ (for native `fetch`).

```bash
# Terminal 1
cd backend
npm install
npm run dev        # http://localhost:4000

# Terminal 2
cd frontend
npm install
npm run dev         # http://localhost:5173
```

Open the frontend URL, the address field is pre-filled with the design brief's running example (`212 Sumac Ridge Lane, Coquitlam, BC`) — hit "Look Up."

## What's next (not built yet)

Per the design brief's build plan, in rough order:

1. ~~A static wildfire-hazard-potential layer to pair with CWFIS.~~ Done — see fire history above.
2. **Real role screens.** This milestone is a bare proof, not the Agent/Homeowner UI from the brief — school catchment, crime density, zoning, walkability, comps are all still just mockup content.
3. **The N/A and "No Zoning Data Available" states** from the brief aren't fully wired here — this milestone only demonstrates the flood/fire-history N/A cases, inline in the results card rather than as the dashed `.na-pill` treatment designed in the brief.
4. **Zoning connectors**, scoped to the six municipalities (Vancouver, Surrey, Burnaby, Richmond, Coquitlam, Abbotsford) — not started.
5. **A fallback geocoder**, given the reliability gap noted above.
6. Everything in the brief's "Deferred to a later phase" section (Underwriter, Municipal, portfolio/radius) — intentionally still out of scope.

## Design reference

The full concept — data model, architecture, role-based screens, and the research behind which map layers matter for which role — lives in the published design brief (Groundtruth/GroundView artifact from the design phase of this project).
