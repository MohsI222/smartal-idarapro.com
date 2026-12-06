/**
 * Vercel Serverless Function - Full Backend
 * This replaces Render with Vercel Serverless Functions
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
      const serverModule = await import('../server/index.ts');
      const { initializeServer } = serverModule;
      await initializeServer();
      app = serverModule.default;
    })();
  }
  await initPromise;
  return app;
}

// Vercel handler - Express app will handle the request
export default async function handler(req: any, res: any) {
  const expressApp = await getApp();
  return expressApp(req, res);
}
