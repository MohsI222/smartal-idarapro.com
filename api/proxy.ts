/**
 * Vercel Serverless Proxy - Forwards /api/* to Render backend
 */
const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req, res) {
  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  try {
    // Copy headers except host
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== 'host') {
        headers.set(key, value);
      }
    }

    const body = req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined;

    const response = await fetch(targetUrl, {
      method: req.method,
      headers: headers,
      body: body,
    });

    // Copy response headers
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    res.status(response.status);
    const responseBody = await response.text();
    res.send(responseBody);
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error.message });
  }
}

