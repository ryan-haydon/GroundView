import { Router } from 'express';
import { suggestAddresses } from '../connectors/autocomplete.js';

export const autocompleteRouter = Router();

autocompleteRouter.get('/autocomplete', async (req, res) => {
  const q = req.query.q;
  if (typeof q !== 'string') {
    res.json([]);
    return;
  }

  try {
    const suggestions = await suggestAddresses(q);
    res.json(suggestions);
  } catch {
    // Typeahead failing silently is fine — it's a convenience, not the
    // primary lookup. The user can still submit the address directly.
    res.json([]);
  }
});
