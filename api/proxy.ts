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
    // Get request body
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await new Promise<Buffer>((resolve) => {
        const chunks: Buffer[] = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', () => resolve(Buffer.alloc(0)));
      });
      console.log(`[Proxy] Request body length: ${body.length}`);
    }

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: req.headers as HeadersInit,
      body: body,
    });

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
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error instanceof Error ? error.message : 'Unknown error' });
  }
}
