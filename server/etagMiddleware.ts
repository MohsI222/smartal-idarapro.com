/**
 * ETag Middleware for HTTP caching
 * Supports 304 Not Modified responses
 */

export function etagMiddleware(req: any, res: any, next: any) {
  const originalJson = res.json;

  res.json = function(data: any) {
    // Generate ETag from data
    const etag = generateETag(data);
    
    // Check client's If-None-Match header
    const clientETag = req.headers['if-none-match'];
    
    if (clientETag && clientETag === etag) {
      res.status(304);
      res.setHeader('ETag', etag);
      res.setHeader('Content-Length', '0');
      return res.end();
    }
    
    // Set ETag header and send data
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=30');
    return originalJson.call(this, data);
  };

  next();
}

function generateETag(data: any): string {
  const str = JSON.stringify(data);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return `"${hash.toString(16)}"`;
}
