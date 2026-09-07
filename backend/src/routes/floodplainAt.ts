import { Router } from 'express';
import { checkFloodplain } from '../connectors/flood.js';

export const floodplainAtRouter = Router();

// Backs the "click a shaded floodplain area on the map for details"
// interaction — reuses the exact same verified point-in-polygon connector
// as /property's flood badge (buffer, CQL intersection, the works), just
// addressable by an arbitrary clicked point instead of a geocoded address.
floodplainAtRouter.get('/floodplain-at', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Query parameters "lat" and "lng" must be numbers.' });
    return;
  }

  try {
    const result = await checkFloodplain(lat, lng);
    // The click popup only shows name/date/source — geometry (the bulk of
    // this connector's payload) isn't needed here the way it is for the
    // per-property map highlight in /api/property.
    if (result.available) {
      res.json({
        ...result,
        features: result.features.map(({ geometry: _geometry, ...rest }) => rest),
      });
      return;
    }
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
