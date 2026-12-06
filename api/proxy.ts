/**
 * Vercel Serverless Proxy - forwards API requests to Render backend
 */
const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req: any, res: any) {
  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  console.log(`[Proxy] ${req.method} ${pathname} -> ${targetUrl}`);

  try {
    // Copy headers (exclude host)
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== 'host' && typeof value === 'string') {
        headers[key] = value;
      }
    }

    // Get request body
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await new Promise<Buffer>((resolve) => {
        const chunks: Buffer[] = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', () => resolve(Buffer.alloc(0)));
      });
    }

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: headers,
      body: body,
    });

    console.log(`[Proxy] Response status: ${response.status}`);

    // Copy status and headers
    res.status(response.status);
    response.headers.forEach((value, key) => {
      if (key !== 'transfer-encoding' && key !== 'connection') {
        res.setHeader(key, value);
      }
    });

    // Send response body
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const responseBody = await response.json();
      console.log(`[Proxy] Response JSON keys:`, Object.keys(responseBody || {}));
      res.json(responseBody);
    } else {
      const responseBody = await response.text();
      console.log(`[Proxy] Response body length: ${responseBody.length}`);
      res.send(responseBody);
    }
    res.end();
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error instanceof Error ? error.message : 'Unknown error' });
  }
}
