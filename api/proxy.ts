/**
 * Vercel Serverless Proxy - Forwards /api/* to Render backend
 */
import { request as http } from 'http';
import { request as https } from 'https';

const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req, res) {
  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  // Copy headers except host
  const headers = { ...req.headers };
  delete headers.host;

  const protocol = RENDER_BACKEND.startsWith('https') ? https : http;

  const proxyReq = protocol.request(targetUrl, {
    method: req.method,
    headers: {
      ...headers,
      host: 'smartal-idarapro-com.onrender.com',
    },
  }, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res);
  });

  proxyReq.on('error', (err) => {
    console.error('[Proxy] Error:', err);
    res.writeHead(502);
    res.end('Bad Gateway');
  });

  req.pipe(proxyReq);
}
