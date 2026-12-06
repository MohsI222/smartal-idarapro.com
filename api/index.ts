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
      console.log('[Vercel] Starting server initialization...');
      const serverModule = await import('../server/index.ts');
      console.log('[Vercel] Server module imported');
      const { initializeServer } = serverModule;
      console.log('[Vercel] Calling initializeServer...');
      await initializeServer();
      console.log('[Vercel] Server initialized');
      app = serverModule.default;
      console.log('[Vercel] Express app loaded');
    })();
  }
  await initPromise;
  return app;
}

// Vercel handler - Express app will handle the request
export default async function handler(req: any, res: any) {
  console.log('[Vercel] Handling request:', req.url);
  const expressApp = await getApp();
  console.log('[Vercel] Express app obtained, delegating...');
  return expressApp(req, res);
}
