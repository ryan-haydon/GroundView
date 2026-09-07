import express from 'express';
import cors from 'cors';
import { propertyRouter } from './routes/property.js';

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;

app.use(cors());
app.use('/api', propertyRouter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`GroundView backend listening on http://localhost:${PORT}`);
});
