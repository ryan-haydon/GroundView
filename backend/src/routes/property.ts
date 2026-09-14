import { Router } from 'express';
import { geocodeAddress } from '../connectors/geocode.js';
import { checkFloodplain } from '../connectors/flood.js';
import { checkFireHistory } from '../connectors/fireHistory.js';
import { checkSeismic } from '../connectors/seismic.js';
import { checkCrimeSeverity } from '../connectors/crime.js';
import { checkZoning } from '../connectors/zoning.js';
import { checkAssessedValue } from '../connectors/assessedValue.js';
import { findNearbySchools } from '../connectors/schools.js';
import { findNearbyPermits } from '../connectors/nearbyPermits.js';
import { findNearbyLiquorStores } from '../connectors/liquorStores.js';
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
    // Walkability is NOT here — see routes/walkability.ts for why.
    const [flood, fireHistory, seismic, crime, zoning, assessedValue, nearbyPermits] = await Promise.all([
      checkFloodplain(geocode.lat, geocode.lng),
      checkFireHistory(geocode.lat, geocode.lng),
      checkSeismic(geocode.lat, geocode.lng),
      checkCrimeSeverity(geocode.lat, geocode.lng),
      checkZoning(geocode.matchedName, geocode.lat, geocode.lng),
      checkAssessedValue(geocode.query, geocode.matchedName),
      findNearbyPermits(geocode.matchedName, geocode.lat, geocode.lng),
    ]);
    // Pure local lookups against bundled data, no network call — don't
    // need a spot in the Promise.all above.
    const schools = findNearbySchools(geocode.lat, geocode.lng);
    const liquorStores = findNearbyLiquorStores(geocode.lat, geocode.lng);

    const profile: PropertyRiskProfile = {
      address,
      geocode,
      flood,
      fireHistory,
      seismic,
      crime,
      zoning,
      assessedValue,
      schools,
      nearbyPermits,
      liquorStores,
    };
    res.json(profile);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
