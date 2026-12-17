import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config();

const app = express();
// Development only: the local API listens on 127.0.0.1 and answers only the local app, not any website the developer happens to open.
app.use(cors({ origin: [/^http:\/\/(localhost|127\.0\.0\.1):\d+$/] }));
app.use(express.json({ limit: '5mb' }));

app.all('/api/:route', async (req, res) => {
  const { route } = req.params;
  // Only the name of a file in this folder (letters, digits, dashes): never a path.
  if (!/^[a-z0-9-]+$/i.test(route)) return res.status(400).json({ error: 'Unknown API route.' });

  if (process.env.GOOGLE_PRIVATE_KEY) {
    process.env.GOOGLE_PRIVATE_KEY = process.env.GOOGLE_PRIVATE_KEY
      .replace(/^"/, '')
      .replace(/"$/, '')
      .replace(/\\n/g, '\n');
  }

  try {
    const module = await import(`./${route}.ts`);
    await module.default(req, res);
  } catch (error: any) {
    console.error(`[Local API] /api/${route}:`, error.message);
    if (!res.headersSent) {
      res.status(404).json({ error: `API route /api/${route} not found`, details: error.message });
    }
  }
});

app.listen(3001, '127.0.0.1', () => {
  console.log('Local API ready at http://127.0.0.1:3001');
});
