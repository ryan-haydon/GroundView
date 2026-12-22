import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { propertyRouter } from './routes/property.js';
import { autocompleteRouter } from './routes/autocomplete.js';
import { nearestResponderRouter } from './routes/nearestResponder.js';
import { crimeOverlayRouter } from './routes/crimeOverlay.js';
import { floodplainAtRouter } from './routes/floodplainAt.js';
import { walkabilityRouter } from './routes/walkability.js';
import { childcareRouter } from './routes/childcare.js';

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;

app.set('trust proxy', 1);
app.use(cors());

// Basic per-IP limit so a public deployment can't be used to hammer the
// upstream government and map services. Generous for human use.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 240;
const hits = new Map<string, { n: number; reset: number }>();
app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  const now = Date.now();
  const key = req.ip ?? '';
  const entry = hits.get(key);
  if (!entry || entry.reset < now) {
    hits.set(key, { n: 1, reset: now + WINDOW_MS });
    return next();
  }
  if (++entry.n > MAX_PER_WINDOW) {
    res.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
    return res.status(429).json({ error: 'Too many requests, please slow down.' });
  }
  next();
});
setInterval(() => {
  const now = Date.now();
  for (const [ip, e] of hits) if (e.reset < now) hits.delete(ip);
}, WINDOW_MS).unref();
app.use('/api', propertyRouter);
app.use('/api', autocompleteRouter);
app.use('/api', nearestResponderRouter);
app.use('/api', crimeOverlayRouter);
app.use('/api', floodplainAtRouter);
app.use('/api', walkabilityRouter);
app.use('/api', childcareRouter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// In production the built frontend is served from the same server, so the
// app is one deployable and the relative /api calls just work.
const FRONTEND_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
if (existsSync(path.join(FRONTEND_DIST, 'index.html'))) {
  app.use(express.static(FRONTEND_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`GroundView backend listening on http://localhost:${PORT}`);
});
