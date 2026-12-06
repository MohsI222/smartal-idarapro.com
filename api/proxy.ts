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
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: req.headers as HeadersInit,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    console.log(`[Proxy] Response status: ${response.status}`);

    // Set status
    res.status(response.status);

    // Copy important headers
    const contentType = response.headers.get('content-type');
    if (contentType) res.setHeader('content-type', contentType);

    // Get and send response
    const text = await response.text();
    console.log(`[Proxy] Response body length: ${text.length}, content-type: ${contentType}`);
    
    if (contentType && contentType.includes('application/json')) {
      res.json(JSON.parse(text));
    } else {
      res.send(text);
    }
  } catch (error: any) {
    console.error('[Proxy] Error:', error);
    if (error.name === 'AbortError') {
      res.status(504).json({ error: 'Gateway Timeout', message: 'Request to Render backend timed out' });
    } else {
      res.status(502).json({ error: 'Bad Gateway', message: error.message || 'Unknown error' });
    }
  }
}
