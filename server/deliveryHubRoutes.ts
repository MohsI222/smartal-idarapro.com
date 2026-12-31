import type express from "express";
import { randomUUID } from "node:crypto";
import { db, getPool } from "./db";
import { verifyToken } from "./crypto.js";
import { emitDatabaseChange } from "./eventEmitter";
import { cache, cacheKeys } from "./cacheManager";
import { uploadToCloudinary } from "./cloudinaryService.js";

/**
 * In-Memory Cache for public store and products with TTL
 * Reduces repeated database queries for public endpoints
 */
const PUBLIC_CACHE_TTL = 90 * 1000; // 90 seconds
const PUBLIC_CACHE_MAX_SIZE = 100;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const publicCache = new Map<string, CacheEntry<any>>();

function getFromCache<T>(key: string): T | null {
  const entry = publicCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    publicCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCache<T>(key: string, data: T): void {
  // Remove expired entries to prevent memory leak
  const now = Date.now();
  for (const [k, v] of publicCache.entries()) {
    if (now > v.expiresAt) {
      publicCache.delete(k);
    }
  }
  
  // Enforce max size
  if (publicCache.size >= PUBLIC_CACHE_MAX_SIZE) {
    const firstKey = publicCache.keys().next().value;
    if (firstKey) publicCache.delete(firstKey);
  }
  
  publicCache.set(key, {
    data,
    expiresAt: Date.now() + PUBLIC_CACHE_TTL
  });
}

/**
 * Invalidate cache for a specific store
 * Call this when products, store settings, or orders change
 */
function invalidateStoreCache(slugOrStoreId: string): void {
  const prefix = slugOrStoreId.startsWith('store:') ? slugOrStoreId : `store:${slugOrStoreId}`;
  const productPrefix = slugOrStoreId.startsWith('products:') ? slugOrStoreId : `products:${slugOrStoreId}`;
  
  for (const key of publicCache.keys()) {
    if (key.startsWith(prefix) || key.startsWith(productPrefix)) {
      publicCache.delete(key);
    }
  }
}

/**
 * Helper: Upload Base64 image/video to Cloudinary and return the URL
 * If the URL is already an external URL (http/https), return it as-is
 * If it's null/undefined/empty string, return null
 */
async function processMediaUrl(url: string | null | undefined, folder: string = 'delivery-hub'): Promise<string | null> {
  // Handle null, undefined, or empty string
  if (!url || url === '') return null;
  
  // If it's already an external URL, return as-is
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  
  // If it's Base64, upload to Cloudinary
  if (url.startsWith('data:')) {
    try {
      // Extract the Base64 data (remove data:image/...;base64, prefix)
      const matches = url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
      if (!matches) {
        console.warn('[processMediaUrl] Invalid Base64 format, returning null');
        return null;
      }
      
      const mimeType = matches[1];
      const base64Data = matches[2];
      const buffer = Buffer.from(base64Data, 'base64');
      
      // Generate appropriate filename based on MIME type
      const isVideo = mimeType.startsWith('video/');
      const extension = isVideo ? 'mp4' : 'jpg';
      const fileName = `upload-${Date.now()}.${extension}`;
      
      // Use video-specific folder for videos
      const uploadFolder = isVideo ? 'delivery-hub-videos' : folder;
      
      console.log('[processMediaUrl] Uploading Base64 to Cloudinary:', {
        mimeType,
        size: buffer.length,
        folder: uploadFolder,
        isVideo
      });
      
      const cloudinaryUrl = await uploadToCloudinary(
        buffer,
        uploadFolder,
        fileName,
        mimeType
      );
      
      console.log('[processMediaUrl] Upload successful:', cloudinaryUrl);
      return cloudinaryUrl;
    } catch (error) {
      console.error('[processMediaUrl] Failed to upload Base64 to Cloudinary:', error);
      // Return null instead of the Base64 to avoid storing it
      return null;
    }
  }
  
  // Unknown format, return null
  console.warn('[processMediaUrl] Unknown URL format, returning null:', url.substring(0, 50));
  return null;
}

/**
 * مسارات قسم رادار الطلبات والتوصيل (Delivery Hub) على الخادم الموثوق.
 *
 * لماذا هذا الملف ضروري: جداول Supabase الخاصة بالقسم (stores/products/orders)
 * محمية بسياسات RLS تشترط `auth.uid() = user_id` لعمليات المالك (إنشاء/تعديل/
 * حذف المتجر والمنتجات، وتحديث حالة الطلب). لكن حسابات هذا التطبيق (بما فيها
 * حساب الأدمن/المالك) تُصادَق عبر نظام JWT خاص بالتطبيق وليس بالضرورة عبر
 * جلسة Supabase Auth حقيقية — فتفشل هذه العمليات لمن لا يملك جلسة كهذه.
 *
 * الحل: هذه المسارات تُدار عبر هذا الخادم فقط (اتصاله بقاعدة البيانات يتجاوز
 * RLS)، وتتحقق من الملكية بنفسها عبر `owner_id` داخلي مربوط بمعرّف مستخدم
 * التطبيق (`delivery_hub_owners`، أنشئ تلقائياً في server/schema.sql).
 *
 * القراءة العامة (واجهة المتجر للعميل، تتبع الطلب، الدردشة) تبقى كما هي عبر
 * Supabase مباشرة من العميل (سياسات RLS العامة already تسمح بها) — لا علاقة
 * لها بهذا الملف.
 */

type Req = express.Request & { userId: string };

// Cache for owner IDs to prevent repeated database queries
const ownerIdCache = new Map<string, string>();
const ownerCreationPromises = new Map<string, Promise<string>>();

async function getOrCreateOwnerId(userId: string): Promise<string> {
  // Check cache first
  const cached = ownerIdCache.get(userId);
  if (cached) {
    return cached;
  }

  // Check if there's already an in-progress creation for this user
  const existingPromise = ownerCreationPromises.get(userId);
  if (existingPromise) {
    return existingPromise;
  }

  // Create new promise and cache it
  const promise = (async () => {
    console.log("[getOrCreateOwnerId] Creating/Getting owner for user:", userId);
    try {
      const existing = await db.prepare(`SELECT owner_id FROM delivery_hub_owners WHERE app_user_id = ?`).get<{
        owner_id: string;
      }>(userId);
      if (existing) {
        console.log("[getOrCreateOwnerId] Found existing owner:", existing.owner_id);
        ownerIdCache.set(userId, existing.owner_id);
        return existing.owner_id;
      }

      console.log("[getOrCreateOwnerId] Creating new owner for user:", userId);
      const ownerId = randomUUID();
      try {
        await db
          .prepare(`INSERT INTO delivery_hub_owners (app_user_id, owner_id) VALUES (?, ?) ON CONFLICT (app_user_id) DO NOTHING`)
          .run(userId, ownerId);
        console.log("[getOrCreateOwnerId] Inserted owner record:", ownerId);
      } catch (insertErr) {
        console.error("[getOrCreateOwnerId] Insert error:", insertErr);
        throw insertErr;
      }

      const row = await db.prepare(`SELECT owner_id FROM delivery_hub_owners WHERE app_user_id = ?`).get<{
        owner_id: string;
      }>(userId);
      if (!row) {
        console.error("[getOrCreateOwnerId] Failed to retrieve owner after insert");
        throw new Error("تعذر إنشاء معرّف المالك لقسم رادار الطلبات والتوصيل");
      }
      console.log("[getOrCreateOwnerId] Successfully retrieved owner:", row.owner_id);
      ownerIdCache.set(userId, row.owner_id);
      return row.owner_id;
    } catch (error) {
      console.error("[getOrCreateOwnerId] Error:", error);
      throw new Error("فشل في تحميل المتجر: " + (error instanceof Error ? error.message : String(error)));
    } finally {
      // Remove from promises map after completion
      ownerCreationPromises.delete(userId);
    }
  })();

  ownerCreationPromises.set(userId, promise);
  return promise;
}

const FALLBACK_IMAGES = {
  product1: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=60",
  product2: "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=60",
  product3: "https://images.unsplash.com/photo-1571091718767-18b5b1457add?auto=format&fit=crop&w=800&q=60",
  banner: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1600&q=60",
};

// Cache for stores to prevent repeated database queries
const storeCache = new Map<string, any>();
const storeCreationPromises = new Map<string, Promise<any>>();

async function ensureStoreForOwner(ownerId: string) {
  // Check cache first
  const cached = storeCache.get(ownerId);
  if (cached) {
    return cached;
  }

  // Check if there's already an in-progress creation for this owner
  const existingPromise = storeCreationPromises.get(ownerId);
  if (existingPromise) {
    return existingPromise;
  }

  // Create new promise and cache it
  const promise = (async () => {
    console.log("[ensureStoreForOwner] Checking for existing store for owner:", ownerId);
    try {
      const existing = await db
        .prepare(`SELECT id, user_id, name, slug, tagline, theme, phone, whatsapp, address, city, country,
                  CASE WHEN banner_url LIKE 'data:%' THEN NULL ELSE banner_url END AS banner_url,
                  CASE WHEN logo_url LIKE 'data:%' THEN NULL ELSE logo_url END AS logo_url,
                  delivery_fee, min_order_amount, is_active, facebook_url, instagram_url, tiktok_url, 
                  youtube_url, twitter_url, custom_domain, created_at, updated_at
                  FROM delivery_hub_stores WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`)
        .get(ownerId);
      if (existing) {
        console.log("[ensureStoreForOwner] Found existing store:", existing.id);
        storeCache.set(ownerId, existing);
        return existing;
      }

      console.log("[ensureStoreForOwner] Creating new store for owner:", ownerId);
      let slug = "demo-store";
      const taken = await db.prepare(`SELECT id FROM delivery_hub_stores WHERE slug = ?`).get(slug);
      if (taken) slug = `demo-store-${Math.random().toString(36).slice(2, 6)}`;

      try {
        const storeId = randomUUID();
        await db.prepare(`
          INSERT INTO delivery_hub_stores (
            id, user_id, name, tagline, slug, phone, whatsapp, address, city, country,
            banner_url, logo_url, facebook_url, instagram_url, tiktok_url, custom_domain,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          storeId,
          ownerId,
          "متجر تجريبي",
          "متجر تجريبي لقسم رادار الطلبات والتوصيل",
          slug,
          "",  // phone
          "",  // whatsapp
          "",  // address
          "",  // city
          "",  // country
          FALLBACK_IMAGES.banner,  // banner_url
          "",  // logo_url
          "",  // facebook_url
          "",  // instagram_url
          "",  // tiktok_url
          "",  // custom_domain
          new Date().toISOString(),
          new Date().toISOString()
        );
      console.log("[ensureStoreForOwner] Created new store:", storeId);
      const newStore = await db.prepare(
        `SELECT id, user_id, name, slug, tagline, theme, phone, whatsapp, address, city, country,
         CASE WHEN banner_url LIKE 'data:%' THEN NULL ELSE banner_url END AS banner_url,
         CASE WHEN logo_url LIKE 'data:%' THEN NULL ELSE logo_url END AS logo_url,
         delivery_fee, min_order_amount, is_active, facebook_url, instagram_url, tiktok_url, 
         youtube_url, twitter_url, custom_domain, created_at, updated_at
         FROM delivery_hub_stores WHERE id = ?`
      ).get(storeId);
      if (newStore) {
        storeCache.set(ownerId, newStore);
        return newStore;
      }
    } catch (createErr) {
      console.error("[ensureStoreForOwner] Create error:", createErr);
      throw createErr;
    }

    // Fallback: return the demo store if creation fails
    console.log("[ensureStoreForOwner] Falling back to demo store");
    const demoStore = await db
      .prepare(
        `SELECT id, user_id, name, slug, tagline, theme, phone, whatsapp, address, city, country,
         CASE WHEN banner_url LIKE 'data:%' THEN NULL ELSE banner_url END AS banner_url,
         CASE WHEN logo_url LIKE 'data:%' THEN NULL ELSE logo_url END AS logo_url,
         delivery_fee, min_order_amount, is_active, facebook_url, instagram_url, tiktok_url, 
         youtube_url, twitter_url, custom_domain, created_at, updated_at
         FROM delivery_hub_stores WHERE slug = 'demo-store'`
      ).get();
    if (demoStore) {
      console.log("[ensureStoreForOwner] Using demo store as fallback:", demoStore.id);
      storeCache.set(ownerId, demoStore);
      return demoStore;
    }

    throw new Error("تعذر إنشاء أو العثور على متجر");
  } catch (error) {
    console.error("[ensureStoreForOwner] Error:", error);
    throw new Error("فشل في تحميل المتجر: " + (error instanceof Error ? error.message : String(error)));
  } finally {
    // Remove from promises map after completion
    storeCreationPromises.delete(ownerId);
  }
  })();

  storeCreationPromises.set(ownerId, promise);
  return promise;
}

// ============================================================
// AUTOMATIC STOCK DEDUCTION FOR ORDERS
// ============================================================
async function deductStockForOrder(orderId: string, userId: string): Promise<void> {
  try {
    const pool = getPool();
    console.log(`[deductStockForOrder] Starting deduction for order: ${orderId}, user: ${userId}`);

    // Get order items
    const orderItemsResult = await pool.query(
      `SELECT product_id, quantity FROM public.delivery_hub_order_items WHERE order_id = $1`,
      [orderId]
    );

    if (orderItemsResult.rows.length === 0) {
      console.log(`[deductStockForOrder] No items found for order: ${orderId}`);
      return;
    }

    console.log(`[deductStockForOrder] Found ${orderItemsResult.rows.length} items in order`);

    // Process each item
    for (const item of orderItemsResult.rows) {
      console.log(`[deductStockForOrder] Processing item: product_id=${item.product_id}, quantity=${item.quantity}`);

      // Get recipe for this product (using user_id as tenant_id for isolation)
      const recipeResult = await pool.query(
        `SELECT id, product_id, product_name FROM inventory_recipes
         WHERE product_id = $1 AND tenant_id = $2 AND is_active = 1`,
        [item.product_id, userId]
      );

      if (recipeResult.rows.length === 0) {
        // No recipe found, skip this item
        console.log(`[deductStockForOrder] No recipe found for product: ${item.product_id}`);
        continue;
      }

      const recipe = recipeResult.rows[0];
      console.log(`[deductStockForOrder] Found recipe: ${recipe.id}, name: ${recipe.name}`);

      // Get recipe items
      const recipeItemsResult = await pool.query(
        `SELECT ingredient_id, quantity, unit_id FROM inventory_recipe_items WHERE recipe_id = $1`,
        [recipe.id]
      );

      console.log(`[deductStockForOrder] Found ${recipeItemsResult.rows.length} recipe items`);

      // Deduct stock for each ingredient
      for (const recipeItem of recipeItemsResult.rows) {
        const quantityToDeduct = recipeItem.quantity * item.quantity;
        console.log(`[deductStockForOrder] Deducting ingredient: ${recipeItem.ingredient_id}, quantity: ${quantityToDeduct}`);

        // Get current stock (using user_id as tenant_id for isolation)
        const currentResult = await pool.query(
          `SELECT id, name, current_stock, min_stock_threshold, unit_id FROM inventory_ingredients WHERE id = $1 AND tenant_id = $2`,
          [recipeItem.ingredient_id, userId]
        );

        if (currentResult.rows.length === 0) {
          console.log(`[deductStockForOrder] Ingredient not found: ${recipeItem.ingredient_id}`);
          continue;
        }

        const ingredient = currentResult.rows[0];
        const newStock = ingredient.current_stock - quantityToDeduct;
        console.log(`[deductStockForOrder] Stock change: ${ingredient.name} ${ingredient.current_stock} → ${newStock}`);

        // Update stock
        await pool.query(
          `UPDATE inventory_ingredients
           SET current_stock = $1
           WHERE id = $2 AND tenant_id = $3`,
          [newStock, recipeItem.ingredient_id, userId]
        );

        // Create stock movement
        await pool.query(
          `INSERT INTO inventory_stock_movements
           (tenant_id, ingredient_id, movement_type, quantity, unit_id,
            reference_type, reference_id, reason, previous_stock, new_stock, performed_by)
           VALUES ($1, $2, 'deduction', $3, $4, 'order', $5, 'Order fulfillment', $6, $7, $8)`,
          [
            userId,
            recipeItem.ingredient_id,
            -quantityToDeduct,
            recipeItem.unit_id,
            orderId,
            ingredient.current_stock,
            newStock,
            userId
          ]
        );
        console.log(`[deductStockForOrder] Created stock movement for ${ingredient.name}`);

        // Check for alerts
        if (newStock <= ingredient.min_stock_threshold) {
          // Check if alert already exists
          const existingAlert = await pool.query(
            `SELECT id FROM inventory_stock_alerts
             WHERE tenant_id = $1 AND ingredient_id = $2 AND alert_type = $3
             AND resolved_at IS NULL
             LIMIT 1`,
            [
              userId,
              recipeItem.ingredient_id,
              newStock <= 0 ? "out_of_stock" : "low_stock"
            ]
          );

          if (existingAlert.rows.length === 0) {
            await pool.query(
              `INSERT INTO inventory_stock_alerts
               (tenant_id, ingredient_id, alert_type, current_stock, threshold)
               VALUES ($1, $2, $3, $4, $5)`,
              [
                userId,
                recipeItem.ingredient_id,
                newStock <= 0 ? "out_of_stock" : "low_stock",
                newStock,
                ingredient.min_stock_threshold
              ]
            );
            console.log(`[deductStockForOrder] Created alert for ingredient: ${ingredient.name} (${newStock})`);
          }
        }
      }
    }

    console.log(`[deductStockForOrder] Stock deducted successfully for order: ${orderId}`);
  } catch (error) {
    console.error("[deductStockForOrder] Error:", error);
    throw error;
  }
}

async function calculateCommissionForOrder(orderId: string, userId: string): Promise<void> {
  try {
    const pool = getPool();

    // Get order details
    const orderResult = await pool.query(
      `SELECT id, store_id, total FROM delivery_hub_orders WHERE id = $1`,
      [orderId]
    );

    if (orderResult.rows.length === 0) {
      console.log(`[calculateCommission] Order not found: ${orderId}`);
      return;
    }

    const order = orderResult.rows[0];
    const storeId = order.store_id;
    const orderAmount = parseFloat(order.total);

    // Get vendor store commission settings
    const storeResult = await pool.query(
      `SELECT id, user_id, commission_type, commission_rate, commission_fixed_amount, per_unit_commission
       FROM vendor_stores
       WHERE delivery_hub_store_id = $1`,
      [storeId]
    );

    if (storeResult.rows.length === 0) {
      console.log(`[calculateCommission] No vendor store found for delivery_hub_store: ${storeId}`);
      return;
    }

    const store = storeResult.rows[0];
    const { commission_type, commission_rate, commission_fixed_amount, per_unit_commission } = store;

    let platformCommission = 0;
    let storeCommission = orderAmount;

    // Calculate commission based on type
    switch (commission_type) {
      case 'fixed_per_sale':
        platformCommission = commission_fixed_amount || 0;
        storeCommission = orderAmount - platformCommission;
        break;
      case 'fixed_per_unit':
        // Get total quantity from order items
        const quantityResult = await pool.query(
          `SELECT COALESCE(SUM(quantity), 0) as total_quantity FROM delivery_hub_order_items WHERE order_id = $1`,
          [orderId]
        );
        const totalQuantity = quantityResult.rows[0].total_quantity;
        platformCommission = (per_unit_commission || 0) * totalQuantity;
        storeCommission = orderAmount - platformCommission;
        break;
      case 'percentage':
        platformCommission = orderAmount * ((commission_rate || 10) / 100);
        storeCommission = orderAmount - platformCommission;
        break;
      case 'exempt':
        platformCommission = 0;
        storeCommission = orderAmount;
        break;
      default:
        // Default to percentage
        platformCommission = orderAmount * ((commission_rate || 10) / 100);
        storeCommission = orderAmount - platformCommission;
    }

    // Create affiliate transaction record
    const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    await pool.query(
      `INSERT INTO affiliate_transactions (id, store_id, transaction_type, amount, commission_amount, platform_commission, store_commission, status)
       VALUES ($1, $2, 'sale', $3, $4, $5, $6, 'approved')`,
      [transactionId, store.id, orderAmount, platformCommission, platformCommission, storeCommission]
    );

    // Update vendor store earnings
    await pool.query(
      `UPDATE vendor_stores
       SET platform_earnings = platform_earnings + $1,
           store_earnings = store_earnings + $2,
           updated_at = NOW()
       WHERE id = $3`,
      [platformCommission, storeCommission, store.id]
    );

    console.log(`[calculateCommission] Commission calculated for order ${orderId}: platform=${platformCommission}, store=${storeCommission}`);
  } catch (error) {
    console.error("[calculateCommission] Error:", error);
    throw error;
  }
}

export function registerDeliveryHubRoutes(app: express.Application, authMiddleware: express.RequestHandler) {
  // Get commission stats for store owner
  app.get("/api/delivery-hub/commission-stats", authMiddleware, async (req, res) => {
    try {
      const userId = (req as Req).userId;
      const pool = getPool();

      const stats = await pool.query(`
        SELECT
          COALESCE(SUM(platform_commission), 0) as total_platform_earnings,
          COALESCE(SUM(store_commission), 0) as total_store_earnings,
          COUNT(*) as total_transactions
        FROM affiliate_transactions
        WHERE store_id IN (SELECT id FROM vendor_stores WHERE user_id = $1 AND is_active = true)
      `, [userId]).then(r => r.rows[0]);

      const recentTransactions = await pool.query(`
        SELECT id, transaction_type, amount, commission_amount, platform_commission, store_commission, status, created_at
        FROM affiliate_transactions
        WHERE store_id IN (SELECT id FROM vendor_stores WHERE user_id = $1)
        ORDER BY created_at DESC
        LIMIT 10
      `, [userId]).then(r => r.rows);

      const vendorStore = await pool.query(`
        SELECT commission_type, commission_rate, commission_fixed_amount, per_unit_commission,
               platform_earnings, store_earnings
        FROM vendor_stores
        WHERE user_id = $1
        LIMIT 1
      `, [userId]).then(r => r.rows[0] || null);

      res.json({
        stats: stats || { total_platform_earnings: 0, total_store_earnings: 0, total_transactions: 0 },
        recentTransactions: recentTransactions || [],
        vendorStore: vendorStore || null
      });
    } catch (error) {
      console.error("[delivery-hub/commission-stats] Error:", error);
      res.status(500).json({ error: "Failed to fetch commission stats" });
    }
  });

  app.get("/api/delivery-hub/store", authMiddleware, async (req, res) => {
    try {
      const userId = (req as Req).userId;
      const ownerId = await getOrCreateOwnerId(userId);
      const store = await ensureStoreForOwner(ownerId);
      res.json({ store });
    } catch (error) {
      console.error("[delivery-hub/store] Error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "فشل تحميل المتجر" });
    }
  });

  app.put("/api/delivery-hub/store", authMiddleware, async (req, res) => {
    try {
      const userId = (req as Req).userId;
      const ownerId = await getOrCreateOwnerId(userId);
      const b = req.body as Record<string, unknown>;
      
      // Validate field lengths
      if (b.name && typeof b.name === 'string' && b.name.length > 500) {
        res.status(400).json({ error: "اسم المتجر طويل جداً (الحد الأقصى 500 حرف)" });
        return;
      }
      if (b.tagline && typeof b.tagline === 'string' && b.tagline.length > 1000) {
        res.status(400).json({ error: "الشعار طويل جداً (الحد الأقصى 1000 حرف)" });
        return;
      }
      if (b.slug && typeof b.slug === 'string' && b.slug.length > 200) {
        res.status(400).json({ error: "الرابط المختصر طويل جداً (الحد الأقصى 200 حرف)" });
        return;
      }
      if (b.phone && typeof b.phone === 'string' && b.phone.length > 50) {
        res.status(400).json({ error: "رقم الهاتف طويل جداً (الحد الأقصى 50 حرف)" });
        return;
      }
      if (b.whatsapp && typeof b.whatsapp === 'string' && b.whatsapp.length > 50) {
        res.status(400).json({ error: "رقم الواتساب طويل جداً (الحد الأقصى 50 حرف)" });
        return;
      }
      // Validate social media URL lengths
      if (b.facebook_url && typeof b.facebook_url === 'string' && b.facebook_url.length > 500) {
        res.status(400).json({ error: "رابط فيسبوك طويل جداً (الحد الأقصى 500 حرف)" });
        return;
      }
      if (b.instagram_url && typeof b.instagram_url === 'string' && b.instagram_url.length > 500) {
        res.status(400).json({ error: "رابط إنستغرام طويل جداً (الحد الأقصى 500 حرف)" });
        return;
      }
      if (b.tiktok_url && typeof b.tiktok_url === 'string' && b.tiktok_url.length > 500) {
        res.status(400).json({ error: "رابط تيك توك طويل جداً (الحد الأقصى 500 حرف)" });
        return;
      }
      if (b.youtube_url && typeof b.youtube_url === 'string' && b.youtube_url.length > 500) {
        res.status(400).json({ error: "رابط يوتيوب طويل جداً (الحد الأقصى 500 حرف)" });
        return;
      }
      // Validate custom domain length and format
      if (b.custom_domain && typeof b.custom_domain === 'string') {
        if (b.custom_domain.length > 255) {
          res.status(400).json({ error: "الدومين المخصص طويل جداً (الحد الأقصى 255 حرف)" });
          return;
        }
        // Basic domain validation (no protocol, no www prefix)
        const domainPattern = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
        if (!domainPattern.test(b.custom_domain.trim())) {
          res.status(400).json({ error: "صيغة الدومين المخصص غير صحيحة (استخدم مثال: mystore.com)" });
          return;
        }
      }
      // Validate video URL length (Base64 videos can be very large)
      if (b.promo_video_url && typeof b.promo_video_url === 'string' && b.promo_video_url.length > 10000000) {
        res.status(400).json({ error: "رابط الفيديو طويل جداً - يرجى استخدام رابط خارجي أو ملف أصغر" });
        return;
      }
      // Validate logo/banner URL length
      if (b.logo_url && typeof b.logo_url === 'string' && b.logo_url.length > 1000000) {
        res.status(400).json({ error: "رابط الشعار طويل جداً - يرجى استخدام صورة أصغر" });
        return;
      }
      if (b.banner_url && typeof b.banner_url === 'string' && b.banner_url.length > 1000000) {
        res.status(400).json({ error: "رابط البانر طويل جداً - يرجى استخدام صورة أصغر" });
        return;
      }
      
      const allowed = [
        "name",
        "slug",
        "tagline",
        "logo_url",
        "banner_url",
        "promo_video_url",
        "theme",
        "phone",
        "whatsapp",
        "facebook_url",
        "instagram_url",
        "tiktok_url",
        "youtube_url",
        "custom_domain",
        "is_active",
      ] as const;
      const sets: string[] = [];
      const values: unknown[] = [];
      
      // Process media URLs separately (upload Base64 to Cloudinary)
      if ('banner_url' in b) {
        const processedUrl = await processMediaUrl(b.banner_url as string | null, 'delivery-hub/banners');
        sets.push('banner_url = ?');
        values.push(processedUrl);
      }
      if ('logo_url' in b) {
        const processedUrl = await processMediaUrl(b.logo_url as string | null, 'delivery-hub/logos');
        sets.push('logo_url = ?');
        values.push(processedUrl);
      }
      if ('promo_video_url' in b) {
        const processedUrl = await processMediaUrl(b.promo_video_url as string | null, 'delivery-hub/videos');
        sets.push('promo_video_url = ?');
        values.push(processedUrl);
      }
      
      // Handle other fields
      for (const key of allowed) {
        if (key in b && key !== 'banner_url' && key !== 'logo_url' && key !== 'promo_video_url') {
          sets.push(`${key} = ?`);
          values.push(b[key]);
        }
      }
      if (sets.length === 0) {
        res.status(400).json({ error: "لا توجد بيانات للتحديث" });
        return;
      }
      values.push(ownerId);
      const store = await db
        .prepare(`UPDATE delivery_hub_stores SET ${sets.join(", ")} WHERE user_id = ? RETURNING *`)
        .get(...values);
      if (!store) {
        res.status(404).json({ error: "المتجر غير موجود" });
        return;
      }
      
      // Invalidate cache for this store's public endpoint
      if (store.slug) {
        cache.invalidate(`delivery-hub:store:${store.slug}`);
        invalidateStoreCache(store.slug);
      }
      
      res.json({ store });
    } catch (error) {
      console.error("[Delivery Hub] Error updating store:", error);
      if (error instanceof Error) {
        // Check for specific database errors
        if (error.message.includes('UNIQUE constraint') || error.message.includes('duplicate key')) {
          res.status(400).json({ error: "الرابط المختصر (slug) مستخدم مسبقاً" });
          return;
        }
        if (error.message.includes('string too long') || error.message.includes('value too long')) {
          res.status(400).json({ error: "بعض الحقول طويلة جداً" });
          return;
        }
      }
      res.status(500).json({ error: "حدث خطأ في الخادم أثناء حفظ البيانات" });
    }
  });

  // GET /api/delivery-hub/products - Fetch products for a store (bypasses RLS for logged-in users)
  app.get("/api/delivery-hub/products", authMiddleware, async (req, res) => {
    try {
      const userId = (req as Req).userId;
      const ownerId = await getOrCreateOwnerId(userId);
      const storeId = req.query.store_id as string;

      if (!storeId) {
        res.status(400).json({ error: "store_id is required" });
        return;
      }

      // Verify the store belongs to this owner
      const owned = await db
        .prepare(`SELECT id FROM delivery_hub_stores WHERE id = ? AND user_id = ?`)
        .get(storeId, ownerId);

      if (!owned) {
        res.status(403).json({ error: "لا تملك هذا المتجر" });
        return;
      }

      // Check cache first
      const cacheKey = cacheKeys.deliveryHubProducts(storeId);
      const cached = cache.getWithETag(cacheKey);
      const clientETag = req.headers['if-none-match'];
      
      if (cached && clientETag && cache.checkETag(cacheKey, clientETag)) {
        res.status(304);
        res.setHeader('ETag', cached.etag);
        res.setHeader('Content-Length', '0');
        return res.end();
      }
      
      if (cached) {
        res.setHeader('ETag', cached.etag);
        return res.json({ products: cached.data });
      }

      // Fetch from database with specific columns only, include external URLs but filter Base64
      const products = await db.prepare(`
        SELECT id, store_id, title, sku, price, original_price, category,
               CASE WHEN image_url LIKE 'data:%' THEN NULL ELSE image_url END AS image_url,
               CASE WHEN video_url LIKE 'data:%' THEN NULL ELSE video_url END AS video_url,
               stock_quantity, low_stock_threshold, in_stock, sort_order
        FROM delivery_hub_products
        WHERE store_id = ?
        ORDER BY sort_order ASC
        LIMIT 20
      `).all(storeId);

      // Cache the result
      const etag = cache.set(cacheKey, products, 60000); // 60 seconds TTL

      res.setHeader('ETag', etag);
      res.json({ products: products || [] });
    } catch (error) {
      console.error("[delivery-hub/products GET] Error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "فشل تحميل المنتجات" });
    }
  });

  app.post("/api/delivery-hub/products", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const b = req.body as {
      store_id: string;
      title: string;
      category?: string;
      description?: string;
      price?: number;
      original_price?: number | null;
      image_url?: string;
      video_url?: string;
      in_stock?: boolean;
      sort_order?: number;
      sku?: string | null;
      stock_quantity?: number;
      low_stock_threshold?: number;
    };
    const owned = await db
      .prepare(`SELECT id FROM delivery_hub_stores WHERE id = ? AND user_id = ?`)
      .get(b.store_id, ownerId);
    if (!owned) {
      res.status(403).json({ error: "لا تملك هذا المتجر" });
      return;
    }
    if (!b.title?.trim()) {
      res.status(400).json({ error: "اسم المنتج مطلوب" });
      return;
    }

    // Check video limit per store (max 3 videos by default for 5 users, configurable via ENV)
    const maxVideosPerStore = parseInt(process.env.MAX_VIDEOS_PER_STORE || '3', 10);
    if (b.video_url && b.video_url.trim()) {
      const videoCount = await db
        .prepare(`SELECT COUNT(*) as count FROM delivery_hub_products WHERE store_id = ? AND video_url IS NOT NULL AND video_url != ''`)
        .get(b.store_id) as { count: number };
      if (videoCount.count >= maxVideosPerStore) {
        res.status(400).json({ error: `لقد وصلت إلى الحد الأقصى لعدد الفيديوهات (${maxVideosPerStore})` });
        return;
      }
    }

    // Process image_url and video_url - upload Base64 to Cloudinary
    const processedImageUrl = await processMediaUrl(b.image_url, 'delivery-hub/products');
    const processedVideoUrl = await processMediaUrl(b.video_url, 'delivery-hub/videos');
    
    const id = randomUUID();
    const product = await db
      .prepare(
        `INSERT INTO delivery_hub_products (id, store_id, title, category, description, price, original_price, image_url, video_url, in_stock, sort_order, sku, stock_quantity, low_stock_threshold)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
      )
      .get(
        id,
        b.store_id,
        b.title.trim(),
        b.category ?? "عام",
        b.description ?? null,
        b.price ?? 0,
        b.original_price ?? null,
        processedImageUrl,
        processedVideoUrl,
        b.in_stock ?? true,
        b.sort_order ?? 0,
        b.sku ?? null,
        b.stock_quantity ?? 0,
        b.low_stock_threshold ?? 5
      );
    
    // Invalidate cache for this store
    cache.invalidate(cacheKeys.deliveryHubProducts(b.store_id));
    invalidateStoreCache(b.store_id);
    
    res.json({ product });
  });

  app.patch("/api/delivery-hub/products/:id", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const productId = String(req.params.id);
    const b = req.body as Record<string, unknown>;
    const allowed = [
      "title",
      "category",
      "description",
      "price",
      "original_price",
      "image_url",
      "video_url",
      "in_stock",
      "sort_order",
      "sku",
      "stock_quantity",
      "low_stock_threshold",
    ] as const;
    const sets: string[] = [];
    const values: unknown[] = [];

    // Check video limit per store when adding a new video (max 3 videos by default for 5 users)
    const maxVideosPerStore = parseInt(process.env.MAX_VIDEOS_PER_STORE || '3', 10);
    if ('video_url' in b && b.video_url && typeof b.video_url === 'string' && b.video_url.trim()) {
      // Get the store_id of the product
      const product = await db
        .prepare(`SELECT store_id FROM delivery_hub_products WHERE id = ?`)
        .get(productId) as { store_id: string } | undefined;
      if (product) {
        const videoCount = await db
          .prepare(`SELECT COUNT(*) as count FROM delivery_hub_products WHERE store_id = ? AND video_url IS NOT NULL AND video_url != '' AND id != ?`)
          .get(product.store_id, productId) as { count: number };
        if (videoCount.count >= maxVideosPerStore) {
          res.status(400).json({ error: `لقد وصلت إلى الحد الأقصى لعدد الفيديوهات (${maxVideosPerStore})` });
          return;
        }
      }
    }

    // Process image_url and video_url separately (upload Base64 to Cloudinary)
    if ('image_url' in b) {
      const processedUrl = await processMediaUrl(b.image_url as string | null, 'delivery-hub/products');
      sets.push('image_url = ?');
      values.push(processedUrl);
    }
    if ('video_url' in b) {
      const processedUrl = await processMediaUrl(b.video_url as string | null, 'delivery-hub/videos');
      sets.push('video_url = ?');
      values.push(processedUrl);
    }
    
    // Handle other fields
    for (const key of allowed) {
      if (key in b && key !== 'image_url' && key !== 'video_url') {
        sets.push(`${key} = ?`);
        values.push(b[key]);
      }
    }
    
    if (sets.length === 0) {
      res.status(400).json({ error: "لا توجد بيانات للتحديث" });
      return;
    }
    values.push(productId, ownerId);
    const product = await db
      .prepare(
        `UPDATE delivery_hub_products SET ${sets.join(", ")}
         WHERE id = ? AND store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id = ?)
         RETURNING *`
      )
      .get(...values);
    if (!product) {
      res.status(404).json({ error: "المنتج غير موجود أو لا تملكه" });
      return;
    }
    
    // Invalidate cache for this store
    const storeId = (product as any).store_id;
    if (storeId) {
      cache.invalidate(cacheKeys.deliveryHubProducts(storeId));
    }
    
    res.json({ product });
  });

  app.delete("/api/delivery-hub/products/:id", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const productId = String(req.params.id);
    
    // Get store_id before deletion for cache invalidation
    const product = await db.prepare(`SELECT store_id FROM delivery_hub_products WHERE id = ?`).get(productId);
    
    const r = await db
      .prepare(
        `DELETE FROM delivery_hub_products WHERE id = ? AND store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id = ?)`
      )
      .run(productId, ownerId);
    if (r.changes === 0) {
      res.status(404).json({ error: "المنتج غير موجود أو لا تملكه" });
      return;
    }
    
    // Invalidate cache for this store
    if (product && product.store_id) {
      cache.invalidate(cacheKeys.deliveryHubProducts(product.store_id));
    }
    
    res.json({ ok: true });
  });

  app.patch("/api/delivery-hub/orders/:id/status", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const orderId = String(req.params.id);
    const status = String((req.body as { status?: string })?.status ?? "");
    const validStatuses = ["pending", "preparing", "delivering", "completed", "cancelled"];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: "حالة غير صالحة" });
      return;
    }
    const order = await db.prepare(`SELECT store_id FROM delivery_hub_orders WHERE id = ?`).get(orderId);
    const r = await db
      .prepare(
        `UPDATE public.delivery_hub_orders SET status = ?
         WHERE id = ? AND store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id = ?)`
      )
      .run(status, orderId, ownerId);
    if (r.changes === 0) {
      res.status(404).json({ error: "الطلب غير موجود أو لا تملكه" });
      return;
    }

    // Emit SSE event for realtime sync
    emitDatabaseChange("UPDATE", "delivery_hub_orders", { userId: ownerId, orderId, status, storeId: order?.store_id });

    // Auto-deduct stock when order is completed
    if (status === "completed") {
      console.log(`[DeliveryHub] Order ${orderId} marked as completed, deducting stock...`);
      try {
        await deductStockForOrder(orderId, userId);
        // Invalidate cache for this store since stock changed
        if (order?.store_id) {
          invalidateStoreCache(order.store_id);
        }
      } catch (error) {
        console.error("[DeliveryHub] Error deducting stock for order:", error);
        // Don't fail the order update if stock deduction fails
      }

      // Calculate and record commission for the platform
      try {
        await calculateCommissionForOrder(orderId, userId);
      } catch (error) {
        console.error("[DeliveryHub] Error calculating commission for order:", error);
        // Don't fail the order update if commission calculation fails
      }
    }

    res.json({ ok: true });
  });

  // Stock Management Routes
  app.patch("/api/delivery-hub/products/:id/stock", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const productId = String(req.params.id);
    const b = req.body as { stock_quantity?: number; low_stock_threshold?: number };
    
    const sets: string[] = [];
    const values: unknown[] = [];
    
    if (typeof b.stock_quantity === "number") {
      sets.push("stock_quantity = ?");
      values.push(b.stock_quantity);
    }
    if (typeof b.low_stock_threshold === "number") {
      sets.push("low_stock_threshold = ?");
      values.push(b.low_stock_threshold);
    }
    
    if (sets.length === 0) {
      res.status(400).json({ error: "لا توجد بيانات للتحديث" });
      return;
    }
    
    values.push(productId, ownerId);
    const product = await db
      .prepare(
        `UPDATE delivery_hub_products SET ${sets.join(", ")}
         WHERE id = ? AND store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id = ?)
         RETURNING id, store_id, title, sku, price, original_price, category, stock_quantity, low_stock_threshold, in_stock`
      )
      .get(...values);
    
    if (!product) {
      res.status(404).json({ error: "المنتج غير موجود أو لا تملكه" });
      return;
    }

    // Invalidate cache for this store
    if (product.store_id) {
      cache.invalidate(cacheKeys.deliveryHubProducts(product.store_id));
      invalidateStoreCache(product.store_id);
    }

    // Emit SSE event for realtime sync
    emitDatabaseChange("UPDATE", "delivery_hub_products", { userId: ownerId, productId });

    res.json({ product });
  });

  // Reset stock quantities to realistic values (for testing/demo purposes)
  app.post("/api/delivery-hub/reset-stock", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    
    // Get all products for this owner
    const products = await db.prepare(`
      SELECT id FROM delivery_hub_products 
      WHERE store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id = ?)
    `).all(ownerId);
    
    if (!products || products.length === 0) {
      res.json({ message: "No products found", updated: 0 });
      return;
    }
    
    // Update each product with a random realistic stock quantity (10-50)
    let updated = 0;
    for (const product of products) {
      const randomStock = Math.floor(Math.random() * 40) + 10; // 10-50
      const randomThreshold = Math.floor(Math.random() * 5) + 3; // 3-8
      await db.prepare(`
        UPDATE delivery_hub_products 
        SET stock_quantity = ?, low_stock_threshold = ?
        WHERE id = ?
      `).run(randomStock, randomThreshold, (product as { id: string }).id);
      updated++;
    }
    
    res.json({ message: `Updated ${updated} products with realistic stock values`, updated });
  });

  app.post("/api/delivery-hub/products/batch", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const b = req.body as { store_id: string; products: Array<{ id?: string; title: string; category?: string; description?: string; price?: number; original_price?: number | null; image_url?: string; video_url?: string; in_stock?: boolean; sort_order?: number; stock_quantity?: number; low_stock_threshold?: number }> };
    
    if (!b.store_id) {
      res.status(400).json({ error: "معرف المتجر مطلوب" });
      return;
    }
    
    const owned = await db
      .prepare(`SELECT id FROM delivery_hub_stores WHERE id = ? AND user_id = ?`)
      .get(b.store_id, ownerId);
    if (!owned) {
      res.status(403).json({ error: "لا تملك هذا المتجر" });
      return;
    }
    
    if (!Array.isArray(b.products) || b.products.length === 0) {
      res.status(400).json({ error: "قائمة المنتجات مطلوبة" });
      return;
    }
    
    const results = [];
    const errors = [];
    
    for (const productData of b.products) {
      try {
        if (!productData.title?.trim()) {
          errors.push({ title: productData.title, error: "العنوان مطلوب" });
          continue;
        }
        
        const id = productData.id || randomUUID();
        const product = await db
          .prepare(
            `INSERT INTO delivery_hub_products (id, store_id, title, category, description, price, original_price, image_url, video_url, in_stock, sort_order, stock_quantity, low_stock_threshold)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET
               title = excluded.title,
               category = excluded.category,
               description = excluded.description,
               price = excluded.price,
               original_price = excluded.original_price,
               image_url = excluded.image_url,
               video_url = excluded.video_url,
               in_stock = excluded.in_stock,
               sort_order = excluded.sort_order,
               stock_quantity = excluded.stock_quantity,
               low_stock_threshold = excluded.low_stock_threshold
             RETURNING *`
          )
          .get(
            id,
            b.store_id,
            productData.title.trim(),
            productData.category ?? "عام",
            productData.description ?? null,
            productData.price ?? 0,
            productData.original_price ?? null,
            productData.image_url ?? null,
            productData.video_url ?? null,
            productData.in_stock ?? true,
            productData.sort_order ?? 0,
            productData.stock_quantity ?? 0,
            productData.low_stock_threshold ?? 5
          );
        
        results.push(product);
      } catch (e) {
        errors.push({ title: productData.title, error: e instanceof Error ? e.message : "خطأ غير معروف" });
      }
    }
    
    res.json({ success: results.length, errors, products: results });
  });

  // Fetch orders via backend to bypass RLS
  app.get("/api/delivery-hub/orders", authMiddleware, async (req, res) => {
    const userId = (req as Req).userId;
    const ownerId = await getOrCreateOwnerId(userId);
    const storeId = String(req.query.store_id || "");

    if (!storeId) {
      res.status(400).json({ error: "معرف المتجر مطلوب" });
      return;
    }

    // Verify ownership
    const owned = await db
      .prepare(`SELECT id FROM delivery_hub_stores WHERE id = ? AND user_id = ?`)
      .get(storeId, ownerId);
    if (!owned) {
      res.status(403).json({ error: "لا تملك هذا المتجر" });
      return;
    }

    // Fetch orders with items
    const orders = await db.prepare(`
      SELECT
        o.id,
        o.store_id,
        o.customer_name,
        o.customer_phone,
        o.address,
        o.notes,
        o.lat,
        o.lng,
        o.status,
        o.created_at,
        CAST(o.total AS REAL) as total,
        json_agg(
          json_build_object(
            'id', oi.id,
            'order_id', oi.order_id,
            'product_id', oi.product_id,
            'title', oi.title,
            'price', CAST(oi.price AS REAL),
            'quantity', oi.quantity
          )
        ) as order_items
      FROM public.delivery_hub_orders o
      LEFT JOIN public.delivery_hub_order_items oi ON o.id = oi.order_id
      WHERE o.store_id = ?
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 50
    `).all(storeId);

    res.json({ orders: orders || [] });
  });

  // Public endpoint to fetch orders for a store (for public store page - no auth required)
  // Note: This is read-only and only shows basic order info, not sensitive customer data
  app.get("/api/delivery-hub/orders/public", async (req, res) => {
    try {
      const storeId = String(req.query.store_id || "");

      if (!storeId) {
        res.status(400).json({ error: "معرف المتجر مطلوب" });
        return;
      }

      // Verify store exists and is active
      const store = await db.prepare(`
        SELECT id FROM delivery_hub_stores WHERE id = ? AND is_active = true
      `).get(storeId);

      if (!store) {
        res.status(404).json({ error: "المتجر غير موجود" });
        return;
      }

      // Fetch orders with items (public view - limited info)
      const orders = await db.prepare(`
        SELECT
          o.id,
          o.store_id,
          o.status,
          o.created_at,
          CAST(o.total AS REAL) as total,
          json_agg(
            json_build_object(
              'id', oi.id,
              'order_id', oi.order_id,
              'product_id', oi.product_id,
              'title', oi.title,
              'price', CAST(oi.price AS REAL),
              'quantity', oi.quantity
            )
          ) as order_items
        FROM public.delivery_hub_orders o
        LEFT JOIN public.delivery_hub_order_items oi ON o.id = oi.order_id
        WHERE o.store_id = ?
        GROUP BY o.id
        ORDER BY o.created_at DESC
        LIMIT 50
      `).all(storeId);

      res.json({ orders: orders || [] });
    } catch (error) {
      console.error("[delivery-hub/orders/public] Error:", error);
      res.status(500).json({ error: "فشل تحميل الطلبات" });
    }
  });

  // Create order via backend to bypass RLS (for public client access)
  app.post("/api/delivery-hub/orders", async (req, res) => {
    try {
      const b = req.body as {
        store_id: string;
        customer_name: string;
        customer_phone: string;
        address?: string;
        notes?: string;
        lat?: number | null;
        lng?: number | null;
        customer_type?: "customer" | "waiter";
        phone_type?: "phone" | "table";
        items: { product_id: string | null; title: string; price: number; quantity: number }[];
      };

      if (!b.store_id || !b.customer_name || !b.customer_phone) {
        res.status(400).json({ error: "البيانات المطلوبة ناقصة" });
        return;
      }

      if (!Array.isArray(b.items) || b.items.length === 0) {
        res.status(400).json({ error: "الطلب يجب أن يحتوي على منتج واحد على الأقل" });
        return;
      }

      // Validate product IDs exist
      const productIds = b.items.map(item => item.product_id).filter(id => id !== null) as string[];
      if (productIds.length > 0) {
        const existingProducts = await db.prepare(`
          SELECT id FROM delivery_hub_products WHERE id IN (${productIds.map(() => '?').join(',')})
        `).all(...productIds);
        const existingIds = new Set((existingProducts || []).map((p: any) => p.id));
        const invalidItems = b.items.filter(item => item.product_id && !existingIds.has(item.product_id));
        if (invalidItems.length > 0) {
          res.status(400).json({ error: "بعض المنتجات لم تعد متوفرة" });
          return;
        }
      }

      const total = b.items.reduce((sum, it) => sum + it.price * it.quantity, 0);
      const orderId = randomUUID();

      await db.prepare(`
        INSERT INTO public.delivery_hub_orders (id, store_id, customer_name, customer_phone, address, notes, lat, lng, total, status, customer_type, phone_type)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `).run(orderId, b.store_id, b.customer_name, b.customer_phone, b.address || null, b.notes || null, b.lat || null, b.lng || null, total, b.customer_type || 'customer', b.phone_type || 'phone');

      for (const item of b.items) {
        const itemId = randomUUID();
        await db.prepare(`
          INSERT INTO public.delivery_hub_order_items (id, order_id, product_id, title, price, quantity)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(itemId, orderId, item.product_id, item.title, item.price, item.quantity);
      }

      // Emit SSE event for realtime sync (fetch store owner for public orders)
      try {
        const store = await db.prepare(`SELECT user_id FROM delivery_hub_stores WHERE id = ?`).get(b.store_id);
        if (store) {
          emitDatabaseChange("INSERT", "delivery_hub_orders", { userId: store.user_id, orderId, storeId: b.store_id });
        }
      } catch (err) {
        console.error("[Delivery Hub] Error emitting SSE event for public order:", err);
        // Don't fail the order creation if SSE emission fails
      }

      res.json({ order_id: orderId });
    } catch (error) {
      console.error("[Delivery Hub] Error creating order:", error);
      res.status(500).json({ error: "فشل إنشاء الطلب" });
    }
  });

  // Public endpoint to fetch order by ID (for order tracking page - no auth required)
  app.get("/api/delivery-hub/orders/:id", async (req, res) => {
    try {
      const orderId = String(req.params.id);
      
      const order = await db.prepare(`
        SELECT 
          o.id,
          o.store_id,
          s.slug as store_slug,
          s.name as store_name,
          s.phone as store_phone,
          s.address as store_address,
          s.logo_url as store_logo_url,
          o.customer_name,
          o.customer_phone,
          o.address,
          o.notes,
          o.lat,
          o.lng,
          o.status,
          o.created_at,
          CAST(o.total AS REAL) as total_amount,
          o.customer_type,
          o.phone_type,
          json_agg(
            json_build_object(
              'id', oi.id,
              'order_id', oi.order_id,
              'product_id', oi.product_id,
              'title', oi.title,
              'price', CAST(oi.price AS REAL),
              'quantity', oi.quantity
            )
          ) as order_items
        FROM public.delivery_hub_orders o
        LEFT JOIN delivery_hub_stores s ON o.store_id = s.id
        LEFT JOIN public.delivery_hub_order_items oi ON o.id = oi.order_id
        WHERE o.id = ?
        GROUP BY o.id, s.slug, s.name, s.phone, s.address, s.logo_url
      `).get(orderId);
      
      if (!order) {
        res.status(404).json({ error: "الطلب غير موجود" });
        return;
      }
      
      res.json({ order });
    } catch (error) {
      console.error("[Delivery Hub] Error fetching order:", error);
      res.status(500).json({ error: "فشل تحميل الطلب" });
    }
  });

  // Public endpoint to fetch order messages (for order tracking page - no auth required)
  app.get("/api/delivery-hub/orders/:id/messages", async (req, res) => {
    try {
      const orderId = String(req.params.id);
      
      const messages = await db.prepare(`
        SELECT id, order_id, sender, message, created_at
        FROM public.delivery_hub_order_messages
        WHERE order_id = ?
        ORDER BY created_at ASC
      `).all(orderId);
      
      res.json({ messages: messages || [] });
    } catch (error) {
      console.error("[Delivery Hub] Error fetching order messages:", error);
      res.status(500).json({ error: "فشل تحميل الرسائل" });
    }
  });

  // Public endpoint to send order message (for order tracking page - no auth required)
  app.post("/api/delivery-hub/orders/:id/messages", async (req, res) => {
    try {
      const orderId = String(req.params.id);
      const b = req.body as { sender: "customer" | "merchant"; message: string };
      
      if (!b.sender || !b.message?.trim()) {
        res.status(400).json({ error: "البيانات المطلوبة ناقصة" });
        return;
      }
      
      const messageId = randomUUID();
      await db.prepare(`
        INSERT INTO public.delivery_hub_order_messages (id, order_id, sender, message)
        VALUES (?, ?, ?, ?)
      `).run(messageId, orderId, b.sender, b.message.trim());
      
      res.json({ message_id: messageId });
    } catch (error) {
      console.error("[Delivery Hub] Error sending order message:", error);
      res.status(500).json({ error: "فشل إرسال الرسالة" });
    }
  });

  // Delete order (for completed/cancelled orders cleanup)
  app.delete("/api/delivery-hub/orders/:id", authMiddleware, async (req, res) => {
    try {
      const userId = (req as Req).userId;
      const ownerId = await getOrCreateOwnerId(userId);
      const orderId = String(req.params.id);
      
      // Verify order ownership
      const order = await db.prepare(`
        SELECT o.id, o.store_id
        FROM public.delivery_hub_orders o
        INNER JOIN delivery_hub_stores s ON o.store_id = s.id
        WHERE o.id = ? AND s.user_id = ?
      `).get(orderId, ownerId);
      
      if (!order) {
        res.status(404).json({ error: "الطلب غير موجود" });
        return;
      }
      
      // Delete order items first
      await db.prepare(`DELETE FROM public.delivery_hub_order_items WHERE order_id = ?`).run(orderId);
      
      // Delete order messages
      await db.prepare(`DELETE FROM public.delivery_hub_order_messages WHERE order_id = ?`).run(orderId);

      // Delete order
      await db.prepare(`DELETE FROM public.delivery_hub_orders WHERE id = ?`).run(orderId);

      // Emit SSE event for realtime sync
      emitDatabaseChange("DELETE", "delivery_hub_orders", { userId: ownerId, orderId });

      res.json({ success: true });
    } catch (error) {
      console.error("[Delivery Hub] Error deleting order:", error);
      res.status(500).json({ error: "فشل حذف الطلب" });
    }
  });

  // Public endpoint to fetch store by slug (for public store page - no auth required)
  app.get("/api/delivery-hub/stores/public/:slug", async (req, res) => {
    try {
      const slug = String(req.params.slug);
      console.log("[delivery-hub/stores/public] Fetching store with slug:", slug);
      
      // Check cache first
      const cacheKey = `delivery-hub:store:${slug}`;
      const cached = cache.getWithETag(cacheKey);
      const clientETag = req.headers['if-none-match'];
      
      if (cached && clientETag && cache.checkETag(cacheKey, clientETag)) {
        res.status(304);
        res.setHeader('ETag', cached.etag);
        res.setHeader('Content-Length', '0');
        return res.end();
      }
      
      if (cached) {
        res.setHeader('ETag', cached.etag);
        return res.json({ store: cached.data });
      }
      
      // Select only light columns, include external URLs but exclude Base64 images
      const store = await db.prepare(`
        SELECT id, name, slug, tagline, theme, 
               CASE WHEN banner_url LIKE 'data:%' THEN NULL ELSE banner_url END AS banner_url,
               CASE WHEN logo_url LIKE 'data:%' THEN NULL ELSE logo_url END AS logo_url,
               CASE WHEN promo_video_url LIKE 'data:%' THEN NULL ELSE promo_video_url END AS promo_video_url,
               phone, whatsapp, address, city, country,
               facebook_url, instagram_url, tiktok_url, youtube_url, twitter_url,
               delivery_fee, min_order_amount, is_active, created_at, updated_at
        FROM delivery_hub_stores
        WHERE slug = ? AND is_active = true
        LIMIT 1
      `).get(slug);
      
      if (!store) {
        console.log("[delivery-hub/stores/public] Store not found:", slug);
        res.status(404).json({ error: "المتجر غير موجود" });
        return;
      }
      
      console.log("[delivery-hub/stores/public] Found store:", store.id);
      
      // Cache the result
      const etag = cache.set(cacheKey, store, 60000); // 60 seconds TTL
      
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300, stale-if-error=86400');
      res.json({ store });
    } catch (error) {
      console.error("[delivery-hub/stores/public] Error:", error);
      res.status(500).json({ error: "فشل تحميل المتجر" });
    }
  });

  // Public endpoint to fetch products for a store by slug (for public store page - no auth required)
  app.get("/api/delivery-hub/products/public/:slug", async (req, res) => {
    try {
      const slug = String(req.params.slug);
      console.log("[delivery-hub/products/public] Fetching products for store with slug:", slug);
      
      // First get the store by slug
      const store = await db.prepare(`
        SELECT id FROM delivery_hub_stores WHERE slug = ? AND is_active = true
      `).get(slug);
      
      if (!store) {
        console.log("[delivery-hub/products/public] Store not found:", slug);
        res.status(404).json({ error: "المتجر غير موجود" });
        return;
      }
      
      // Check cache first
      const cacheKey = cacheKeys.deliveryHubProducts((store as { id: string }).id);
      const cached = cache.getWithETag(cacheKey);
      const clientETag = req.headers['if-none-match'];
      
      if (cached && clientETag && cache.checkETag(cacheKey, clientETag)) {
        res.status(304);
        res.setHeader('ETag', cached.etag);
        res.setHeader('Content-Length', '0');
        return res.end();
      }
      
      if (cached) {
        res.setHeader('ETag', cached.etag);
        return res.json({ products: cached.data });
      }
      
      // Fetch products for this store - include media URLs but exclude Base64
      const { limit = 20, offset = 0 } = req.query;
      const products = await db.prepare(`
        SELECT id, store_id, title, sku, price, original_price, category, 
               CASE WHEN image_url LIKE 'data:%' THEN NULL ELSE image_url END AS image_url,
               CASE WHEN video_url LIKE 'data:%' THEN NULL ELSE video_url END AS video_url,
               stock_quantity, low_stock_threshold, in_stock, sort_order
        FROM delivery_hub_products
        WHERE store_id = ? AND is_active = true
        ORDER BY sort_order ASC
        LIMIT ? OFFSET ?
      `).all((store as { id: string }).id, Number(limit), Number(offset));
      
      console.log("[delivery-hub/products/public] Found products:", products?.length || 0);
      
      // Cache the result
      const etag = cache.set(cacheKey, products, 60000); // 60 seconds TTL
      
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300, stale-if-error=86400');
      res.json({ products: products || [] });
    } catch (error) {
      console.error("[delivery-hub/products/public] Error:", error);
      res.status(500).json({ error: "فشل تحميل المنتجات" });
    }
  });

  // Public endpoint to fetch products for a store by store_id (for stock alerts - no auth required)
  app.get("/api/delivery-hub/products/public", async (req, res) => {
    try {
      const storeId = req.query.store_id as string;
      if (!storeId) {
        res.status(400).json({ error: "store_id is required" });
        return;
      }

      console.log("[delivery-hub/products/public] Fetching products for store_id:", storeId);

      // Pagination parameters
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      // Fetch products for this store (including out-of-stock for alerts)
      const products = await db.prepare(`
        SELECT id, store_id, title, sku, stock_quantity, low_stock_threshold, image_url, video_url, category, description, price, sort_order, created_at
        FROM delivery_hub_products
        WHERE store_id = ?
        ORDER BY sort_order ASC
        LIMIT ? OFFSET ?
      `).all(storeId, limit, offset);

      console.log("[delivery-hub/products/public] Found products:", products?.length || 0);
      res.json({ products: products || [] });
    } catch (error) {
      console.error("[delivery-hub/products/public] Error:", error);
      res.status(500).json({ error: "فشل تحميل المنتجات" });
    }
  });
}
