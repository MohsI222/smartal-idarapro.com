/**
 * Simple In-Memory Cache with TTL and ETag support
 * Reduces database calls for frequently accessed data
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
  etag: string;
}

class SimpleCache {
  private cache = new Map<string, CacheEntry<any>>();
  private defaultTTL = 60000; // 60 seconds default

  set<T>(key: string, data: T, ttl: number = this.defaultTTL): string {
    // Generate ETag from data hash (simple stringified hash for now)
    const etag = this.generateETag(data);
    
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
      ttl,
      etag,
    });
    
    return etag;
  }

  get<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;

    const now = Date.now();
    if (now - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return null;
    }

    return entry.data as T;
  }

  getWithETag<T>(key: string): { data: T; etag: string } | null {
    const entry = this.cache.get(key);
    if (!entry) return null;

    const now = Date.now();
    if (now - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return null;
    }

    return { data: entry.data as T, etag: entry.etag };
  }

  checkETag(key: string, clientETag: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;

    const now = Date.now();
    if (now - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return false;
    }

    return entry.etag === clientETag;
  }

  invalidate(key: string): void {
    this.cache.delete(key);
  }

  invalidatePattern(pattern: string): void {
    const regex = new RegExp(pattern);
    for (const key of this.cache.keys()) {
      if (regex.test(key)) {
        this.cache.delete(key);
      }
    }
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }

  private generateETag(data: any): string {
    // Simple hash using JSON stringify (for production, use crypto.createHash)
    const str = JSON.stringify(data);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return `"${hash.toString(16)}"`;
  }
}

// Global cache instance
export const cache = new SimpleCache();

// Cache key generators
export const cacheKeys = {
  inventoryProducts: (userId: string) => `inventory:products:${userId}`,
  deliveryHubProducts: (storeId: string) => `delivery-hub:products:${storeId}`,
  deliveryHubOrders: (storeId: string) => `delivery-hub:orders:${storeId}`,
  posSales: (userId: string) => `pos:sales:${userId}`,
};
