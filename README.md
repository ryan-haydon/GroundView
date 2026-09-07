# GroundView

Address in, real BC/federal data connectors, a map that shows what's actually known — and says N/A, honestly, for what isn't.

This is milestone 1 of the MVP: prove the hardest part (real government connectors, with correct handling of missing and unreliable data) works end to end, before building out the full Agent/Homeowner UI from the design brief.

## What's here

- **`backend/`** — Node + TypeScript + Express API.
  - `GET /api/property?address=...` → geocodes the address (NRCan Geolocator API), then fans out in parallel to BC's floodplain dataset and CWFIS's daily fire danger rating.
- **`frontend/`** — React + TypeScript + Tailwind + MapLibre GL JS.
  - Address search → calls the backend → renders the property on a map, with the floodplain polygon shaded if one exists, plus flood and fire-danger badges.

All three connectors are **free and keyless** — no API keys, no `.env` file needed for this milestone.

## Data sources (verified live, not guessed)

| Source | Endpoint | Notes |
|---|---|---|
| Geocoding | `https://geolocator.api.geo.ca/` | NRCan Geolocator API. Returns a flat JSON array, not GeoJSON. **Intermittently flaky** — see below. |
| Flood | `https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows` | WFS 2.0, `outputFormat=json`. Only ~130 polygons exist province-wide — this is a *studied-areas* dataset, not a full-coverage flood-risk layer. |
| Wildfire | `https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wfs`, layer `public:fdr_current_shp` | WFS 2.0. `GRIDCODE` 0–4 = Low/Moderate/High/Very High/Extreme, confirmed against the layer's own legend — 0 is Low, not "no data." **Daily, weather-driven** — this is not a static hazard layer like flood; the UI always shows an as-of date. |

**Why flood returns `available: false` instead of a risk score when there's no match:** the BC dataset only contains polygons where a floodplain study was actually done. An empty result could mean "confirmed not a floodplain" or "never studied" — there's no way to tell them apart from this data alone. The product's stance (see the design brief) is to never guess: no polygon means `N/A`, not "low risk." See the comment block in `backend/src/connectors/flood.ts`.

**The geocoder is unreliable in a way worth knowing about before you debug it as your own bug:** querying the exact same known-good address back to back returned an empty result roughly 2 times out of 5 in testing, with no error or rate-limit response — it just silently returns `[]`. `geocode.ts` retries up to 3 times with backoff, which brought 8/8 test runs to a real result, but that's a mitigation, not a guarantee. Before this goes near production, evaluate a fallback geocoder rather than trusting retries alone.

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

1. **A static wildfire-hazard-potential layer to pair with CWFIS.** Fire danger rating alone is misleading on its own — a "Low" reading in September says nothing about August risk during a drought. Needs a structural/historical hazard layer alongside the daily one; not sourced yet.
2. **Real role screens.** This milestone is a bare proof, not the Agent/Homeowner UI from the brief — school catchment, crime density, zoning, walkability, comps are all still just mockup content.
3. **The N/A and "No Zoning Data Available" states** from the brief aren't fully wired here — this milestone only demonstrates the flood/wildfire N/A cases, inline in the results card rather than as the dashed `.na-pill` treatment designed in the brief.
4. **Zoning connectors**, scoped to the six municipalities (Vancouver, Surrey, Burnaby, Richmond, Coquitlam, Abbotsford) — not started.
5. **A fallback geocoder**, given the reliability gap noted above.
6. Everything in the brief's "Deferred to a later phase" section (Underwriter, Municipal, portfolio/radius) — intentionally still out of scope.

## Design reference

The full concept — data model, architecture, role-based screens, and the research behind which map layers matter for which role — lives in the published design brief (Groundtruth/GroundView artifact from the design phase of this project).
