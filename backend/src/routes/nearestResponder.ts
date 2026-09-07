import { Router } from 'express';
import { findNearestFirstResponder } from '../connectors/firstResponders.js';
import type { FirstResponderType } from '../types.js';

export const nearestResponderRouter = Router();

const VALID_TYPES: FirstResponderType[] = ['POLICE', 'FIRE', 'AMBULANCE'];

// Separate from GET /property on purpose: this hits a shared public routing
// service (OSRM) per call, so it should only run when a user actually clicks
// one of the three "nearest ___" buttons for an already-looked-up property,
// not on every address search.
nearestResponderRouter.get('/nearest-responder', async (req, res) => {
  const { lat, lng, type } = req.query;
  const latNum = Number(lat);
  const lngNum = Number(lng);

  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
    res.status(400).json({ error: 'Query parameters "lat" and "lng" must be numbers.' });
    return;
  }
  if (typeof type !== 'string' || !VALID_TYPES.includes(type as FirstResponderType)) {
    res.status(400).json({ error: `Query parameter "type" must be one of: ${VALID_TYPES.join(', ')}` });
    return;
  }

  try {
    const result = await findNearestFirstResponder(latNum, lngNum, type as FirstResponderType);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
