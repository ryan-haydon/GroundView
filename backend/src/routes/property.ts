import { Router } from 'express';
import { geocodeAddress } from '../connectors/geocode.js';
import { checkFloodplain } from '../connectors/flood.js';
import { checkFireDanger } from '../connectors/wildfire.js';
import { checkFireHistory } from '../connectors/fireHistory.js';
import type { PropertyRiskProfile } from '../types.js';

export const propertyRouter = Router();

propertyRouter.get('/property', async (req, res) => {
  const address = req.query.address;
  if (typeof address !== 'string' || address.trim().length === 0) {
    res.status(400).json({ error: 'Query parameter "address" is required.' });
    return;
  }

  try {
    const geocode = await geocodeAddress(address);
    // Independent connectors, fan out in parallel — this is the pattern the
    // rest of the free-tier sources should follow as they're added.
    const [flood, wildfire, fireHistory] = await Promise.all([
      checkFloodplain(geocode.lat, geocode.lng),
      checkFireDanger(geocode.lat, geocode.lng),
      checkFireHistory(geocode.lat, geocode.lng),
    ]);

    const profile: PropertyRiskProfile = { address, geocode, flood, wildfire, fireHistory };
    res.json(profile);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
