/**
 * Vercel Serverless entry — Express app with `/api/...` routes (`server/index.ts`).
 * `vercel.json` rewrites `/api/:path*` → `/api/index.ts`
 *
 * deploy-bump: force Git/Vercel to pick up a fresh deployment (avoid stale Production pointer).
 */
import app from "../server/index";

// Add simple health check for debugging
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Vercel serverless is working' });
});

// Vercel requires the app to be exported as default
// The app will handle the request/response automatically
// Database initialization happens lazily in server/index.ts when needed
export default app;
