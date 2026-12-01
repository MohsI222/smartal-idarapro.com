/**
 * Vercel Serverless Proxy - Forwards /api/* to Render backend
 */
const RENDER_BACKEND = 'https://smartal-idarapro-com.onrender.com';

export default async function handler(req, res) {
  const { pathname, search } = new URL(req.url, `http://${req.headers.host}`);
  const targetUrl = `${RENDER_BACKEND}${pathname}${search}`;

  try {
    // Copy headers except host
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== 'host') {
        headers[key] = value;
      }
    }

    // Handle body for POST/PUT/PATCH
    let body = undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => data += chunk);
        req.on('end', () => resolve(data));
        req.on('error', reject);
      });
    }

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
    
    // Handle response body
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const responseBody = await response.json();
      res.json(responseBody);
    } else {
      const responseBody = await response.text();
      res.send(responseBody);
    }
  } catch (error) {
    console.error('[Proxy] Error:', error);
    res.status(502).json({ error: 'Bad Gateway', message: error.message });
  }
}

