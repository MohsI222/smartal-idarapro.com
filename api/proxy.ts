/**
 * Vercel Serverless Proxy - Simple fetch-based proxy to Render
 */
const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req, res) {
  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  console.log(`[Proxy] ${req.method} ${pathname} -> ${targetUrl}`);

  try {
    // Simple headers copy
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== 'host' && key !== 'content-length') {
        headers[key] = value;
      }
    }

    // Get body using promises
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await new Promise((resolve) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', () => resolve(Buffer.alloc(0)));
      });
    }

    console.log(`[Proxy] Body length: ${body ? body.length : 0}`);

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: headers,
      body: body,
    });

    console.log(`[Proxy] Response status: ${response.status}`);

    // Copy status and headers
    res.status(response.status);
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    // Get full response and send
    const responseBody = await response.text();
    console.log(`[Proxy] Response body length: ${responseBody.length}`);
    res.send(responseBody);
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error.message });
  }
}


