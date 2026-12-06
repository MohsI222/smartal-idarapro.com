/**
 * Vercel Serverless entry — Not used (frontend connects directly to Render)
 * This file is kept for compatibility but not actively used
 */
import express from 'express';

const app = express();

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Frontend on Vercel, Backend on Render' });
});

export default app;
