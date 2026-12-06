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
// We initialize it immediately but don't await to avoid blocking the export
// The database will be ready for most requests, and subsequent calls are cached
let dbInitPromise: Promise<void> | null = null;

function ensureDatabaseInitialized(): Promise<void> {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase()
      .then(() => console.log("[api/index.ts] Database initialized successfully"))
      .catch((err) => {
        console.error("[api/index.ts] Failed to initialize database:", err);
        // Don't throw - let individual requests handle their own errors
        dbInitPromise = null; // Allow retry on next call
      });
  }
  return dbInitPromise;
}

// Start database initialization immediately (non-blocking)
ensureDatabaseInitialized();

// Vercel requires the app to be exported as default
// The app will handle the request/response automatically
export default app;
