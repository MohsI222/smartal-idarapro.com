/**
 * Response Size Logger Middleware
 * Logs responses larger than 50KB to identify egress sources
 */

const LARGE_RESPONSE_THRESHOLD = 50 * 1024; // 50 KB

export function responseLogger(req: any, res: any, next: any) {
  const originalSend = res.send;
  const originalJson = res.json;

  let responseSize = 0;

  res.send = function(data: any) {
    if (data) {
      responseSize = Buffer.byteLength(data);
    }
    
    if (responseSize > LARGE_RESPONSE_THRESHOLD) {
      console.log(`[ResponseLogger] LARGE RESPONSE: ${req.method} ${req.path} - Size: ${(responseSize / 1024).toFixed(2)} KB (${responseSize} bytes)`);
    }
    
    return originalSend.call(this, data);
  };

  res.json = function(data: any) {
    const jsonStr = JSON.stringify(data);
    responseSize = Buffer.byteLength(jsonStr);
    
    if (responseSize > LARGE_RESPONSE_THRESHOLD) {
      console.log(`[ResponseLogger] LARGE RESPONSE: ${req.method} ${req.path} - Size: ${(responseSize / 1024).toFixed(2)} KB (${responseSize} bytes)`);
    }
    
    return originalJson.call(this, data);
  };

  next();
}
