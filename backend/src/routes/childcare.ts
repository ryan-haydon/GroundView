import { Router } from 'express';
import { findNearbyChildcare } from '../connectors/childcare.js';

export const childcareRouter = Router();

// Deliberately NOT part of /api/property's Promise.all — see ChildcareResult
// in types.ts. Confirmed live: this specific WFS layer took 2-3 seconds per
// query, consistently, well past every connector actually in the main
// fan-out (flood included, on the same host). Same reasoning already
// applied to walkability (Overpass) and nearest-responder (OSRM): fetched
// only when the Homeowner view's "Show Nearby Childcare" toggle is actually
// clicked, not on every address search.
childcareRouter.get('/childcare', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Query parameters "lat" and "lng" must be numbers.' });
    return;
  }

  try {
    const result = await findNearbyChildcare(lat, lng);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
