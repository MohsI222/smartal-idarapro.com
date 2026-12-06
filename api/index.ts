/**
 * Vercel Serverless entry — Simple Express app for testing
 */
import express from 'express';

const app = express();

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Vercel serverless is working' });
});

export default app;
