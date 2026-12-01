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

    // Get body
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: headers,
      body: body,
    });

    // Copy status and headers
    res.status(response.status);
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    // Stream response
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(decoder.decode(value, { stream: true }));
    }
    res.end();
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error.message });
  }
}


