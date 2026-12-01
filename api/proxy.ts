/**
 * Vercel Serverless API Entry - Import full Express app
 */
import { initDatabase } from "../server/db";
import app from "../server/index";

// Initialize database on Vercel (serverless) - fire and forget
// initDatabase has internal promise caching to prevent multiple calls
initDatabase()
  .then(() => console.log("[api/proxy.ts] Database initialized successfully"))
  .catch((err) => console.error("[api/proxy.ts] Failed to initialize database:", err));

// Vercel requires the app to be exported as default
export default app;


