/**
 * Vercel Express App Entry Point
 * This file exports the Express app for Vercel deployment
 * The actual app is defined in server/index.ts
 */
import './server/loadEnv.js';
import 'express-async-errors';

// Lazy initialization
let app: any = null;
let initPromise: Promise<void> | null = null;

async function getApp() {
  if (app) return app;
  if (!initPromise) {
    initPromise = (async () => {
      const serverModule = await import('./server/index.ts');
      const { initializeServer } = serverModule;
      await initializeServer();
      app = serverModule.default;
    })();
  }
  await initPromise;
  return app;
}

// Export the app as default for Vercel
export default await getApp();
