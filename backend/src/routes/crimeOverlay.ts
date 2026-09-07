import { Router } from 'express';
import { getCrimeOverlay } from '../connectors/crimeOverlay.js';

export const crimeOverlayRouter = Router();

// Independent of any address lookup — feeds the map's "Show crime overlay"
// toggle, which a user can turn on without ever searching a property.
crimeOverlayRouter.get('/crime-overlay', async (_req, res) => {
  try {
    const result = await getCrimeOverlay();
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(502).json({ error: message });
  }
});
