/**
 * Vercel Serverless entry — Express app with `/api/...` routes (`server/index.ts`).
 * `vercel.json` rewrites `/api/:path*` → `/api`; `vercelApiUrlRestore` restores the full path.
 *
 * deploy-bump: force Git/Vercel to pick up a fresh deployment (avoid stale Production pointer).
 */
import { initDatabase } from "../server/db";
import app from "../server/index";

// Initialize database on Vercel (serverless) - MUST complete before handling requests
// This ensures the database is ready before the serverless function accepts any request
let dbInitialized = false;
let dbInitPromise: Promise<void> | null = null;

async function ensureDatabaseInitialized(): Promise<void> {
  if (dbInitialized) return;
  if (!dbInitPromise) {
    dbInitPromise = initDatabase()
      .then(() => {
        dbInitialized = true;
        console.log("[api/index.ts] Database initialized successfully");
      })
      .catch((err) => {
        console.error("[api/index.ts] Failed to initialize database:", err);
        dbInitPromise = null;
        throw err;
      });
  }
  await dbInitPromise;
}

// Wrap the app to ensure database is initialized before handling requests
export default async function handler(req: any, res: any) {
  await ensureDatabaseInitialized();
  return app(req, res);
}
