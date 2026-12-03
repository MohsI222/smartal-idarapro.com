/**
 * Vercel Serverless entry — Express app with `/api/...` routes (`server/index.ts`).
 * `vercel.json` rewrites `/api/:path*` → `/api`; `vercelApiUrlRestore` restores the full path.
 *
 * deploy-bump: force Git/Vercel to pick up a fresh deployment (avoid stale Production pointer).
 */
import { initDatabase } from "../server/db";
import app from "../server/index";

// Initialize database on Vercel (serverless) - fire and forget with caching
// initDatabase has internal promise caching to prevent multiple calls
// This is async but we don't await it to avoid blocking cold starts
// The database will be ready for most requests, and subsequent calls are cached
initDatabase()
  .then(() => console.log("[api/index.ts] Database initialized successfully"))
  .catch((err) => {
    console.error("[api/index.ts] Failed to initialize database:", err);
    // Don't throw - let individual requests handle their own errors
  });

// Vercel requires the app to be exported as default
export default app;
