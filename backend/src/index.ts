import express from 'express';
import cors from 'cors';
import { propertyRouter } from './routes/property.js';
import { autocompleteRouter } from './routes/autocomplete.js';
import { nearestResponderRouter } from './routes/nearestResponder.js';
import { crimeOverlayRouter } from './routes/crimeOverlay.js';
import { floodplainAtRouter } from './routes/floodplainAt.js';
import { walkabilityRouter } from './routes/walkability.js';
import { childcareRouter } from './routes/childcare.js';

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;

app.use(cors());
app.use('/api', propertyRouter);
app.use('/api', autocompleteRouter);
app.use('/api', nearestResponderRouter);
app.use('/api', crimeOverlayRouter);
app.use('/api', floodplainAtRouter);
app.use('/api', walkabilityRouter);
app.use('/api', childcareRouter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`GroundView backend listening on http://localhost:${PORT}`);
});
