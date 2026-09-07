import { Router } from 'express';
import { checkWalkability } from '../connectors/walkability.js';

export const walkabilityRouter = Router();

// Deliberately NOT part of /api/property's Promise.all. Confirmed live: a
// single walkability lookup routinely took 15-20+ seconds end to end once
// Overpass's public mirrors needed a retry (a real, frequent occurrence —
// see walkability.ts), which would have made every address search that
// slow for every user, just to compute one of several risk signals. Same
// reasoning already applied to nearest-responder and the crime/floodplain
// map overlays: a slow or unreliable shared external service gets its own
// on-demand endpoint, fetched separately (here: asynchronously, right after
// the fast property lookup resolves) rather than gating the whole page on
// its worst-case latency.
walkabilityRouter.get('/walkability', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Query parameters "lat" and "lng" must be numbers.' });
    return;
  }

  try {
    const result = await checkWalkability(lat, lng);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
