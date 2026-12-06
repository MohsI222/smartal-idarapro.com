/**
 * Vercel Serverless Function - Full Backend
 * This replaces Render with Vercel Serverless Functions
 */
import './server/loadEnv.js';
import 'express-async-errors';

// Lazy initialization
let app: any = null;
let initPromise: Promise<void> | null = null;

async function ensureInitialized() {
  if (app) return app;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const serverModule = await import('../server/index.ts');
    const { initializeServer } = serverModule;
    await initializeServer();
    app = serverModule.default;
  })();

  await initPromise;
  return app;
}

// Vercel handler - wrap Express app
export default async function handler(req: any, res: any) {
  const expressApp = await ensureInitialized();
  
  // Use Express to handle the request
  return new Promise((resolve, reject) => {
    expressApp(req, res, (err: any) => {
      if (err) return reject(err);
      resolve(res);
    });
  });
}
