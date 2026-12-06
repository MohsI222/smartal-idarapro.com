/**
 * Vercel Serverless Proxy - forwards API requests to Render backend
 */
const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req: any, res: any) {
  // Test endpoint
  if (req.url.includes('/test')) {
    res.json({ test: true, message: 'Proxy is working' });
    return;
  }

  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  console.log(`[Proxy] ${req.method} ${pathname} -> ${targetUrl}`);

  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers: req.headers as HeadersInit,
    });

    console.log(`[Proxy] Response status: ${response.status}`);

    res.status(response.status);
    response.headers.forEach((value, key) => {
      if (key !== 'transfer-encoding' && key !== 'connection') {
        res.setHeader(key, value);
      }
    });

    const text = await response.text();
    console.log(`[Proxy] Response body length: ${text.length}`);
    res.send(text);
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error instanceof Error ? error.message : 'Unknown error' });
  }
}
