# GroundView

Address in, real BC/federal data connectors, a map that shows what's actually known — and says N/A, honestly, for what isn't.

This is milestone 1 of the MVP: prove the hardest part (real government connectors, with correct handling of missing and unreliable data) works end to end, before building out the full Agent/Homeowner UI from the design brief.

## What's here

- **`backend/`** — Node + TypeScript + Express API.
  - `GET /api/property?address=...` → geocodes the address (NRCan Geolocator API), then fans out in parallel to BC's floodplain dataset, a historical fire frequency/severity score from the National Fire Database, and Statistics Canada's Crime Severity Index.
  - `GET /api/autocomplete?q=...` → address typeahead suggestions (Photon), independent of the geocoder above.
  - `GET /api/nearest-responder?lat=...&lng=...&type=POLICE|FIRE|AMBULANCE` → nearest BC first-responder facility of that type (straight-line, against a bundled ~1,054-row GeoBC dataset) plus a real driving route to it (OSRM). Separate from `/property` on purpose — see below.
  - `GET /api/crime-overlay` → all 7 BC CMAs this app has crime data for, as GeoJSON polygons each carrying their own Crime Severity Index — independent of any address lookup, feeds the map's "Show crime overlay" toggle. Cached in memory for an hour since CSI only updates ~yearly.
- **`frontend/`** — React + TypeScript + Tailwind + MapLibre GL JS.
  - Address search with a live autocomplete dropdown (debounced, arrow-key navigable) → calls the backend → renders the property on a map, with the floodplain polygon shaded if one exists, plus flood, fire-history, and crime badges.
  - A "Show floodplains" toggle renders every BC-designated floodplain visible in the current map view (a WMS overlay, same dataset as the flood connector) — not just the one polygon (if any) matching the searched property, so a user can see nearby floodplains while panning around.
  - A "Show crime overlay" toggle shades BC's 7 named metro areas by Crime Severity Index (a choropleth fill, colour-stepped at the same 85/115/160 breakpoints as the property badge) — click a shaded area for its exact score. Works without ever searching an address; fetched once lazily on first toggle-on.
  - Three "Emergency response distance" buttons — Nearest Police Station, Nearest Fire Hall, Nearest Ambulance — fetch on click (not bundled into the initial lookup) and draw a colour-matched marker + driving route on the map for whichever ones have been clicked, alongside driving km/minutes and straight-line km.
  - Hovering any badge shows a styled card (`InfoTooltip.tsx`, not the browser's native `title` tooltip) explaining the methodology — same pattern across flood, fire history, and crime, kept in sync by hand with the actual thresholds/logic in each connector.
  - The flood badge is compact ("Flood Plain: Yes/No"). The "No" state keeps a visually distinct dashed/muted style and its hover card spells out that "No" means *no study on file*, not confirmed flood-free — the badge text alone can't carry that distinction, so the card has to.

All connectors are **free and keyless** — no API keys, no `.env` file needed for this milestone.

## Data sources (verified live, not guessed)

| Source | Endpoint | Notes |
|---|---|---|
| Geocoding | `https://geolocator.api.geo.ca/` | NRCan Geolocator API. Returns a flat JSON array, not GeoJSON. **Intermittently flaky** — see below. |
| Address typeahead | `https://photon.komoot.io/api/` | A different service than the geocoder above, on purpose — see below. `bbox`-restricted to BC. |
| Flood | `https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows` | WFS 2.0, `outputFormat=json`. Only ~130 polygons exist province-wide — this is a *studied-areas* dataset, not a full-coverage flood-risk layer. |
| Fire history (static) | `https://geoserver.cwfif.nrcan.gc.ca/geoserver/ows`, layer `public:NFDB_point` | WFS 2.0, plain `latitude`/`longitude`/`year`/`size_ha` properties — no geometry reprojection needed. The live version of the National Fire Database; **18,696 records vs. 10,000** in a `FireHistory.csv` extract that prompted this connector, so the live source is used instead of bundling the file. |
| Crime | `geo.statcan.gc.ca` (CMA boundary lookup) + `www150.statcan.gc.ca/t1/wds` (data) | Two real services chained: an Esri REST point-in-polygon query against StatCan's own CMA boundary layer to find which metro area (if any) a point falls in, then StatCan's Web Data Service to fetch two of that geography's statistics — Crime Severity Index (table 35-10-0026) and the raw incident rate (table 35-10-0177). See below for why both exist. |
| Nearest first responder | `backend/data/first-responders.csv` (GeoBC, bundled) + `https://router.project-osrm.org` (routing) | "Nearest" is decided locally (haversine against the bundled 1,054-row dataset) — no external call needed for that part. A real driving route/time is then fetched from OSRM's public demo routing instance for just the one winning candidate. |
| Crime overlay | Same StatCan services as the Crime badge, fetched for all 7 CMAs at once with geometry instead of one at a time via point-in-polygon | Server-side geometry generalization (Esri's `maxAllowableOffset`) shrinks the 7-polygon response from ~1.4MB to ~57KB — a province-scale visual doesn't need survey-precision boundaries. See below for two real bugs found batching the StatCan calls for all 7 at once. |

**Two real bugs found and fixed batching the crime overlay's 7 StatCan lookups** (one call per CMA would work but is unfriendly to a free public API — see the "why separate endpoint" note below for the same reasoning applied elsewhere in this app): (1) firing all 7 as concurrent `Promise.all` calls got an HTTP `430` from StatCan's WDS every time, confirmed reproducible — fixed by batching into a single pair of WDS calls (its request bodies are arrays specifically to support this). (2) Naively matching the batched response back to each CMA **by array index** silently produced wrong values for every CMA except whichever happened to sort first — confirmed live: WDS does not preserve request order once enough items are batched (sent member IDs `[48, 54, 55, 39, 37, 38, 56]`, got back re-sorted ascending as `[37, 38, 39, 48, 54, 55, 56]`). An earlier 3-item test happened to already be in ascending order, which is why this looked order-preserving until tested at the real scale. Fixed by matching each result back to its request using the `coordinate`/`vectorId` fields WDS echoes in every response object, never by position. See the comment block in `backend/src/connectors/crime.ts`'s `fetchSeriesBatch`.

**Why "nearest first responder" is a separate on-demand endpoint, not part of `/api/property`:** it costs a call to OSRM's shared public demo instance — same "fine for development, not for production traffic" caveat as Photon and the OSM tiles elsewhere in this app. Doing that automatically for all three types on every address search would triple the load on a free shared service for data most lookups won't need; the three buttons fetch only when actually clicked. **A documented simplification, not a bug:** "nearest" is decided by straight-line distance against the dataset, then a driving route is fetched only to that one facility — not to several nearby candidates to find whichever is fastest to actually drive to. A river, a highway with no nearby crossing, etc. can make the straight-line-nearest station a real (if usually small) undercount of true response distance. **Two real bugs found and fixed building the map side of this feature:** (1) MapLibre's `'load'` event fires once per map instance; the old code guarded a later effect with `map.isStyleLoaded() ? run() : map.once('load', run)`, which is correct for the map's *initial* load but wrong for anything after — if `isStyleLoaded()` read `false` at the wrong moment (e.g. right after a `fitBounds` triggered new tile loads), `once('load', ...)` waited for an event that would never fire again, silently dropping that click's marker forever. Confirmed live: clicking Police then Fire only ever showed Police's marker. (2) MapLibre only re-measures its canvas on the window's own resize event, not when its container div changes size for some other reason — and this container shrinks as each button's result row renders in above it. `fitBounds` was positioning markers using the container's stale, pre-shrink height, placing two of three visibly above/below the actually-rendered map area. Fixed with a `ResizeObserver` plus an explicit synchronous `map.resize()` right before every `fitBounds` call, closing the async race between the two. See the comment blocks in `frontend/src/components/RiskMap.tsx`.

**Why autocomplete uses a different service than the geocode itself:** checked NRCan's Geolocator first, since it's already in use — it doesn't do prefix matching on a house-number-led query ("212 Sumac" returns a lake in Quebec and an intersection in Penticton, nothing relevant). Photon does real prefix matching and its `bbox` param scopes results to BC. Selecting a suggestion re-runs the normal `/api/property` lookup against the suggestion's text rather than trusting Photon's coordinates — one authoritative geocode source in the app, not two silently different ones depending on how the user got there. Photon's public instance is a shared demo service, same caveat as the OSM map tiles already in use: fine for development, needs a self-hosted instance or paid provider before real traffic. One more thing worth knowing if you're extending this: Node's default `fetch` User-Agent gets a silent 503 from Photon's edge — `autocomplete.ts` sends an explicit one.

**A daily CWFIS fire-danger-rating connector was built and then removed.** It worked and was verified live, but it's a weather-forecast-style value ("today's fire danger") that isn't relevant to the real estate agent / homeowner audience this product targets — they care whether an area has historically burned, not today's conditions. That connector may be worth reviving for a future underwriter role, where day-of conditions matter more; it isn't here now, deliberately, not because it was broken.

**Why flood returns `available: false` instead of a risk score when there's no match:** the BC dataset only contains polygons where a floodplain study was actually done. An empty result could mean "confirmed not a floodplain" or "never studied" — there's no way to tell them apart from this data alone. The product's stance (see the design brief) is to never guess: no polygon means `N/A`, not "low risk." See the comment block in `backend/src/connectors/flood.ts`.

**Two real bugs in the flood connector, found by building the "show floodplains" toggle and then checking a user-reported discrepancy against it — not by inspection:**

1. **Bounding-box false positives.** The original filter used a plain WFS `bbox` parameter, which matches when the *feature's* bounding box overlaps the query box — not when its actual shape does. Some of these floodplain polygons are long, thin, river-following shapes (one "Okanagan River" polygon has a 57km × 13km bounding box), so a point many km from the actual river could still "match." Caught live: 101 Main Street, Penticton reported `available: true`, but toggling the floodplain overlay on the map showed nothing there — the matched polygon's real shape doesn't come anywhere near it. Fixed by filtering with `INTERSECTS(GEOMETRY, <buffer polygon>)` via CQL instead of `bbox` — true polygon-vs-polygon intersection.
2. **Geocoding precision gap, once the intersection check was actually exact.** After fixing (1), a previously-confirmed match (1531 Central Avenue, Grand Forks) started returning `N/A`. NRCan's Geolocator had resolved that address to a *street centroid* (category `"Street"`), not the house point — about 1.3km from the real location. The search buffer widened from 150m to 500m specifically to absorb this class of geocoding imprecision (verified empirically: 500m was the minimum that caught it, and re-tested against every known non-match to confirm it didn't create new false positives). This is a compensation, not a fix — a long street's centroid could still be further than 500m from a specific house. See the comment block in `flood.ts` for the full trail.

**Fire history is scored differently from flood on purpose:** the National Fire Database attempts nationwide historical coverage (with its own stated caveat that completeness varies by era/agency), unlike the flood dataset's studied-areas-only design — so `fireCount: 0` nearby is a real, meaningful result, not a coverage gap, and this connector is `available: true` even when nothing is found. The score itself (`backend/src/connectors/fireHistory.ts`) is a frequency/severity model in the actuarial sense: fire count within 25km since 1970 is frequency, hectares burned is severity, and hectares-burned-per-year is roughly the two combined. The 25km radius and the Low/Moderate/Elevated/High thresholds were validated empirically (Coquitlam ≈ Low, Kamloops ≈ Elevated, Kelowna/West Kelowna ≈ High) but are hand-set, not statistically calibrated — treat them as a documented starting point, not a finished actuarial model.

**Crime severity alone isn't a useful measure of frequency — even though it sounds like one.** The Crime Severity Index (table 35-10-0026) is StatCan's headline crime statistic, but per their own methodology it's already "a weighted volume measure of crime" — count of each offence type × a severity weight, summed and per-capita normalized (national 2006 baseline = 100). It's not severity-only; more incidents of a given type does raise it. But a blended number hides the difference between "lots of minor crime" and "a few severe incidents" landing on the same value. So the crime connector fetches a second, genuinely distinct StatCan table (35-10-0177, "Total, all violations," rate per 100,000 population) — the plain, unweighted incident count, shown alongside CSI rather than blended into it. **A real gotcha found building this:** the two tables use different internal StatCan "memberId"s for the *same* CMA — e.g. Kamloops is memberId 54 in the CSI table but 55 in the incident-rate table, confirmed by querying both live and comparing. `crime.ts` keeps two separate lookup maps, both keyed by the CMA's stable real-world `CMAPUID`, rather than assuming one geography id works across tables.

**A geocoding bug found via user testing, not proactively:** searching a real, existing address — "38054 Third Avenue, Squamish, British Columbia" — plotted the pin on Hemlock Avenue, an unrelated street. NRCan's Geolocator returns multiple `"locate"` candidates for an ambiguous or multi-token query, and they are **not sorted by relevance** — verified live, the array had "Third Avenue, Squamish, British Columbia" (the correct match) sitting third, behind "Hemlock Avenue, Squamish" and others. The old logic just took the first non-intersection result, silently trusting an ordering the API doesn't actually provide. Fixed in `geocode.ts` by extracting the street name (and locality, if given) from the query and preferring a candidate whose own name matches both — falling back to the old "first result" behaviour only when nothing in the response actually matches what was searched for.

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
