/**
 * Vercel Serverless Function - Full Backend
 * This replaces Render with Vercel Serverless Functions
 */
import './server/loadEnv.js';
import 'express-async-errors';

// Lazy initialization - only run once
let isInitialized = false;
let initPromise: Promise<void> | null = null;

async function ensureInitialized() {
  if (isInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const { initializeServer } = await import('../server/index.ts');
      await initializeServer();
      isInitialized = true;
    } catch (error) {
      console.error("[Vercel] Initialization failed:", error);
      throw error;
    }
  })();

  return initPromise;
}

// Import the Express app and wrap it for Vercel
let app: any = null;

async function getApp() {
  await ensureInitialized();
  if (!app) {
    app = (await import('../server/index.ts')).default;
  }
  return app;
}

// Vercel will call this function for each request
export default async function handler(req: any, res: any) {
  const expressApp = await getApp();
  return expressApp(req, res);
}
