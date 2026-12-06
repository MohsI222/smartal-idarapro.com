/**
 * Vercel Serverless Function - Full Backend
 * This replaces Render with Vercel Serverless Functions
 */
import { createServer } from '@vercel/node';
import './server/loadEnv.js';
import 'express-async-errors';

// Lazy initialization - no top-level await
let server: any = null;
let initPromise: Promise<void> | null = null;

async function initialize() {
  if (!initPromise) {
    initPromise = (async () => {
      const serverModule = await import('../server/index.ts');
      const { initializeServer } = serverModule;
      await initializeServer();
      const app = serverModule.default;
      server = createServer(app);
    })();
  }
  await initPromise;
}

// Vercel handler
export default async function handler(req: any, res: any) {
  await initialize();
  return server(req, res);
}
