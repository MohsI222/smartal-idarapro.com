import "./loadEnv.js";
import "express-async-errors";
import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import sharp from "sharp";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { registerBackendServices } from "./backendServices";
import { registerBase44StudioRoutes } from "./base44Studio";
import { registerTlErpRoutes } from "./tlErpRoutes";
import { registerDeliveryHubRoutes } from "./deliveryHubRoutes";
import { registerPosAgentRoutes } from "./posAgentRoutes";
import contractsRoutes, { initContractsTables } from "./contractsRoutes";
import gpsRoutes from "./gpsRoutes";
import nfcRoutes from "./nfcRoutes";
import inventoryRoutes from "./inventoryRoutes";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
import { getTlUploadRoot, getUploadDir } from "./paths";
import { getVisaRadarProService } from "./visaRadarPro";
import { randomUUID } from "node:crypto";
import { db, initDatabase, runPostSchemaMigrations, getPool } from "./db";
import { hashPassword, signToken, verifyPassword, verifyToken } from "./crypto";
import { ensureSuperAdmin, genReferralCode } from "./seed";
import { eventEmitter, emitDatabaseChange } from "./eventEmitter";
import {
  applySecurityMiddleware,
  authAdminBootstrapLimiter,
  authLoginLimiter,
  authRegisterLimiter,
  authSupabaseOauthLimiter,
  createAuthOriginGuard,
  createProductionCorsOptions,
} from "./middleware";
import { sanitizeEmail, sanitizeUserDisplayName } from "./stringUtil";
import { paramString } from "./reqParams";
import { vercelApiUrlRestore } from "./vercelUrlMiddleware";
import { customDomainMiddleware } from "./customDomainMiddleware";
import {
  resolveGeminiImageApiKey,
} from "./aiImageGeneration";
import { initializeSupabaseStorage, uploadFile } from "./supabaseStorage";
import cloudinaryRouter from "./cloudinaryRoutes";
import { cache, cacheKeys } from "./cacheManager";
import { etagMiddleware } from "./etagMiddleware";
import { responseLogger } from "./responseLogger";

const DEFAULT_TRIAL_BALANCE = 1000;

async function migrateDeliveryHubStockFields() {
  try {
    // Check if stock_quantity column exists
    const checkResult = await db.prepare(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'delivery_hub_products' 
      AND column_name = 'stock_quantity'
    `).get();
    
    if (!checkResult) {
      console.log("[Migration] Adding stock_quantity and low_stock_threshold columns to delivery_hub_products table...");
      await db.prepare(`
        ALTER TABLE public.delivery_hub_products 
        ADD COLUMN stock_quantity INTEGER NOT NULL DEFAULT 0
      `).run();
      await db.prepare(`
        ALTER TABLE public.delivery_hub_products 
        ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 5
      `).run();
      console.log("[Migration] Stock fields added successfully");
    } else {
      console.log("[Migration] Stock fields already exist, checking for NULL values...");
      // Update existing products that have NULL values
      const updateResult = await db.prepare(`
        UPDATE public.delivery_hub_products 
        SET stock_quantity = 0, low_stock_threshold = 5
        WHERE stock_quantity IS NULL OR low_stock_threshold IS NULL
      `).run();
      if (updateResult.changes > 0) {
        console.log(`[Migration] Updated ${updateResult.changes} products with default stock values`);
      }
    }

    // Check if sku column exists
    const skuCheckResult = await db.prepare(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'delivery_hub_products' 
      AND column_name = 'sku'
    `).get();
    
    if (!skuCheckResult) {
      console.log("[Migration] Adding sku column to delivery_hub_products table...");
      await db.prepare(`
        ALTER TABLE public.delivery_hub_products 
        ADD COLUMN sku VARCHAR(50)
      `).run();
      console.log("[Migration] SKU column added successfully");
    }
  } catch (error: any) {
    console.error("[Migration] Error adding stock fields:", error.message);
    // Don't throw - allow app to start even if migration fails
  }
}

async function migrateDeliveryHubStoreFields() {
  try {
    // Check each column individually and add only missing ones
    const columnsToAdd = [
      { name: 'address', type: 'TEXT' },
      { name: 'city', type: 'TEXT' },
      { name: 'country', type: 'TEXT' },
      { name: 'phone', type: 'TEXT' },
      { name: 'whatsapp', type: 'TEXT' },
      { name: 'logo_url', type: 'TEXT' },
      { name: 'promo_video_url', type: 'TEXT' }
    ];

    for (const col of columnsToAdd) {
      const check = await db.prepare(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_name = 'delivery_hub_stores' 
        AND column_name = ?
      `).get(col.name);
      
      if (!check) {
        console.log(`[Migration] Adding column ${col.name} to delivery_hub_stores...`);
        await db.prepare(`
          ALTER TABLE public.delivery_hub_stores 
          ADD COLUMN ${col.name} ${col.type}
        `).run();
        console.log(`[Migration] Column ${col.name} added successfully`);
      } else {
        console.log(`[Migration] Column ${col.name} already exists`);
      }
    }
    
    console.log("[Migration] delivery_hub_stores migration completed");
  } catch (error: any) {
    console.error("[Migration] Error adding delivery_hub_stores columns:", error.message);
    // Don't throw - allow app to start even if migration fails
  }
}

async function migratePosAgentCheckFields() {
  try {
    // Check if check_number column exists
    const checkNumberResult = await db.prepare(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'pos_agent_sales'
      AND column_name = 'check_number'
    `).get();

    if (!checkNumberResult) {
      console.log("[Migration] Adding check_number column to pos_agent_sales...");
      await db.prepare(`
        ALTER TABLE pos_agent_sales
        ADD COLUMN check_number TEXT
      `).run();
      console.log("[Migration] check_number column added successfully");
    }

    // Check if check_holder_name column exists
    const checkHolderNameResult = await db.prepare(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'pos_agent_sales'
      AND column_name = 'check_holder_name'
    `).get();

    if (!checkHolderNameResult) {
      console.log("[Migration] Adding check_holder_name column to pos_agent_sales...");
      await db.prepare(`
        ALTER TABLE pos_agent_sales
        ADD COLUMN check_holder_name TEXT
      `).run();
      console.log("[Migration] check_holder_name column added successfully");
    }

    // Check if check_holder_cin column exists
    const checkHolderCinResult = await db.prepare(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'pos_agent_sales'
      AND column_name = 'check_holder_cin'
    `).get();

    if (!checkHolderCinResult) {
      console.log("[Migration] Adding check_holder_cin column to pos_agent_sales...");
      await db.prepare(`
        ALTER TABLE pos_agent_sales
        ADD COLUMN check_holder_cin TEXT
      `).run();
      console.log("[Migration] check_holder_cin column added successfully");
    }

    // Check if tpe_transaction_id column exists
    const tpeTransactionIdResult = await db.prepare(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'pos_agent_sales'
      AND column_name = 'tpe_transaction_id'
    `).get();

    if (!tpeTransactionIdResult) {
      console.log("[Migration] Adding tpe_transaction_id column to pos_agent_sales...");
      await db.prepare(`
        ALTER TABLE pos_agent_sales
        ADD COLUMN tpe_transaction_id TEXT
      `).run();
      console.log("[Migration] tpe_transaction_id column added successfully");
    }
  } catch (error: any) {
    console.error("[Migration] Error migrating pos_agent fields:", error.message);
  }
}

async function migrateInventoryUpdatedAt() {
  try {
    // Update null updated_at values to NOW()
    const result = await db.prepare(`
      UPDATE inventory_products
      SET updated_at = NOW()
      WHERE updated_at IS NULL
    `).run();
    if (result.changes > 0) {
      console.log(`[Migration] Updated ${result.changes} products with null updated_at`);
    }

    // Create function to update updated_at
    try {
      await db.prepare(`
        CREATE OR REPLACE FUNCTION update_inventory_updated_at()
        RETURNS TRIGGER AS $$
        BEGIN
          NEW.updated_at = NOW();
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
      `).run();
      console.log("[Migration] Created update_inventory_updated_at function");
    } catch (error: any) {
      console.error("[Migration] Error creating function:", error.message);
    }

    // Create trigger to auto-update updated_at on any UPDATE
    try {
      await db.prepare(`
        DROP TRIGGER IF EXISTS update_inventory_products_updated_at ON inventory_products
      `).run();
    } catch (error: any) {
      // Ignore if trigger doesn't exist
    }

    await db.prepare(`
      CREATE TRIGGER update_inventory_products_updated_at
      BEFORE UPDATE ON inventory_products
      FOR EACH ROW
      EXECUTE FUNCTION update_inventory_updated_at()
    `).run();
    console.log("[Migration] Created trigger to auto-update updated_at on stock change");
  } catch (error: any) {
    console.error("[Migration] Error creating updated_at trigger:", error.message);
  }
}

async function initializeLoyaltyPoints() {
  try {
    const pool = getPool();

    // Create customer_loyalty table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS customer_loyalty (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        phone_number TEXT NOT NULL,
        store_id TEXT NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 0,
        points INTEGER NOT NULL DEFAULT 0,
        total_spent DOUBLE PRECISION NOT NULL DEFAULT 0,
        last_visit_at TIMESTAMPTZ,
        reward_redeemed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(phone_number, store_id)
      )
    `);

    console.log("[Loyalty] Customer loyalty table initialized");
  } catch (error: any) {
    console.error("[Loyalty] Error initializing loyalty points:", error.message);
  }
}

async function migrateDeliveryHubOrderFields() {
  try {
    const pool = getPool();

    // Add lat, lng columns to delivery_hub_orders
    try {
      await pool.query(`
        ALTER TABLE public.delivery_hub_orders
        ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION
      `);
      await pool.query(`
        ALTER TABLE public.delivery_hub_orders
        ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION
      `);
      console.log("[Migration] lat, lng columns added to delivery_hub_orders");
    } catch (e) {
      console.log("[Migration] lat, lng columns already exist or error:", e);
    }

    // Add address column if it doesn't exist (schema has customer_address but actual column is address)
    try {
      await pool.query(`
        ALTER TABLE public.delivery_hub_orders
        ADD COLUMN IF NOT EXISTS address TEXT
      `);
      console.log("[Migration] address column added to delivery_hub_orders");
    } catch (e) {
      console.log("[Migration] address column already exists or error:", e);
    }

    // Add title, price columns to delivery_hub_order_items
    try {
      await pool.query(`
        ALTER TABLE public.delivery_hub_order_items
        ADD COLUMN IF NOT EXISTS title TEXT
      `);
      await pool.query(`
        ALTER TABLE public.delivery_hub_order_items
        ADD COLUMN IF NOT EXISTS price DOUBLE PRECISION NOT NULL DEFAULT 0
      `);
      console.log("[Migration] title, price columns added to delivery_hub_order_items");
    } catch (e) {
      console.log("[Migration] title, price columns already exist or error:", e);
    }

    // Add product_name column if it doesn't exist
    try {
      await pool.query(`
        ALTER TABLE public.delivery_hub_order_items
        ADD COLUMN IF NOT EXISTS product_name TEXT
      `);
      console.log("[Migration] product_name column added to delivery_hub_order_items");
    } catch (e) {
      console.log("[Migration] product_name column already exists or error:", e);
    }

    // Add unit_price column if it doesn't exist
    try {
      await pool.query(`
        ALTER TABLE public.delivery_hub_order_items
        ADD COLUMN IF NOT EXISTS unit_price DOUBLE PRECISION NOT NULL DEFAULT 0
      `);
      console.log("[Migration] unit_price column added to delivery_hub_order_items");
    } catch (e) {
      console.log("[Migration] unit_price column already exists or error:", e);
    }

    console.log("[Migration] Delivery Hub order fields migration completed");
  } catch (error: any) {
    console.error("[Migration] Error migrating delivery hub order fields:", error.message);
  }
}

async function migrateAutoRealEstateDateFields() {
  try {
    // Add insurance_expiry column
    await db.prepare(`
      ALTER TABLE auto_real_estate
      ADD COLUMN IF NOT EXISTS insurance_expiry TEXT
    `).run();
    console.log("[Migration] insurance_expiry column added to auto_real_estate");
  } catch (error: any) {
    if (error.message.includes('already exists')) {
      console.log("[Migration] insurance_expiry column already exists");
    } else {
      console.error("[Migration] Error adding insurance_expiry:", error.message);
    }
  }

  // Add tax_expiry column
  try {
    await db.prepare(`
      ALTER TABLE auto_real_estate
      ADD COLUMN IF NOT EXISTS tax_expiry TEXT
    `).run();
    console.log("[Migration] tax_expiry column added to auto_real_estate");
  } catch (error: any) {
    if (error.message.includes('already exists')) {
      console.log("[Migration] tax_expiry column already exists");
    } else {
      console.error("[Migration] Error adding tax_expiry:", error.message);
    }
  }
}

async function migrateGpsAndRelatedTables() {
  // Create worker_location_logs table
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS worker_location_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        worker_id TEXT NOT NULL REFERENCES tl_workers (id) ON DELETE CASCADE,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        accuracy DOUBLE PRECISION,
        timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        source TEXT NOT NULL DEFAULT 'manual'
      )
    `).run();
    console.log("[Migration] worker_location_logs table created");
  } catch (error: any) {
    console.error("[Migration] Error creating worker_location_logs table:", error.message);
  }

  // Create gps_tracking_logs table (for continuous background GPS tracking)
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS gps_tracking_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        accuracy REAL,
        altitude REAL,
        speed REAL,
        heading REAL,
        timestamp BIGINT NOT NULL,
        context TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
    console.log("[Migration] gps_tracking_logs table created");
  } catch (error: any) {
    console.error("[Migration] Error creating gps_tracking_logs table:", error.message);
  }

  // Drop and recreate table to remove foreign key constraint
  try {
    await db.prepare(`DROP TABLE IF EXISTS gps_tracking_logs`).run();
    await db.prepare(`
      CREATE TABLE gps_tracking_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        employee_id TEXT,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        accuracy REAL,
        altitude REAL,
        speed REAL,
        heading REAL,
        timestamp BIGINT NOT NULL,
        context TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
    console.log("[Migration] gps_tracking_logs table recreated without foreign key");
  } catch (error: any) {
    console.log("[Migration] Recreate check:", error.message);
  }

  // Add employee_id column if it doesn't exist (for existing databases)
  try {
    await db.prepare(`
      ALTER TABLE gps_tracking_logs ADD COLUMN IF NOT EXISTS employee_id TEXT
    `).run();
    console.log("[Migration] employee_id column added to gps_tracking_logs");
  } catch (error: any) {
    console.log("[Migration] employee_id column check:", error.message);
  }

  // Add phone_number column for delivery hub order tracking
  try {
    await db.prepare(`
      ALTER TABLE gps_tracking_logs ADD COLUMN IF NOT EXISTS phone_number TEXT
    `).run();
    console.log("[Migration] phone_number column added to gps_tracking_logs");
  } catch (error: any) {
    console.log("[Migration] phone_number column check:", error.message);
  }

  // Add GPS columns to users table for quick access
  try {
    await db.prepare(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_latitude DOUBLE PRECISION
    `).run();
    await db.prepare(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_longitude DOUBLE PRECISION
    `).run();
    await db.prepare(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_gps_time TEXT
    `).run();
    console.log("[Migration] GPS columns added to users table");
  } catch (error: any) {
    console.log("[Migration] GPS columns check:", error.message);
  }

  // Create visit_verifications table
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS visit_verifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        worker_id TEXT NOT NULL REFERENCES tl_workers (id) ON DELETE CASCADE,
        customer_id TEXT,
        customer_name TEXT,
        customer_latitude DOUBLE PRECISION,
        customer_longitude DOUBLE PRECISION,
        worker_latitude DOUBLE PRECISION NOT NULL,
        worker_longitude DOUBLE PRECISION NOT NULL,
        distance_meters DOUBLE PRECISION,
        is_verified BOOLEAN NOT NULL DEFAULT false,
        visit_type TEXT NOT NULL,
        visit_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        notes TEXT
      )
    `).run();
    console.log("[Migration] visit_verifications table created");
  } catch (error: any) {
    console.error("[Migration] Error creating visit_verifications table:", error.message);
  }

  // Add GPS location fields to tl_vehicle_logs
  try {
    await db.prepare(`
      ALTER TABLE tl_vehicle_logs ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
    `).run();
    await db.prepare(`
      ALTER TABLE tl_vehicle_logs ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
    `).run();
    console.log("[Migration] GPS location fields added to tl_vehicle_logs");
  } catch (error: any) {
    if (error.message.includes('already exists')) {
      console.log("[Migration] GPS location fields already exist in tl_vehicle_logs");
    } else {
      console.error("[Migration] Error migrating GPS fields to tl_vehicle_logs:", error.message);
    }
  }



  // Create cash_expenses table
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS cash_expenses (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        employee_id TEXT,
        amount DOUBLE PRECISION NOT NULL,
        category TEXT NOT NULL,
        description TEXT,
        expense_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).run();
    console.log("[Migration] cash_expenses table created");
  } catch (error: any) {
    console.error("[Migration] Error creating cash_expenses table:", error.message);
  }

  // Create cash_drawer_summaries table
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS cash_drawer_summaries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        employee_id TEXT,
        summary_date DATE NOT NULL,
        opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
        total_sales DOUBLE PRECISION NOT NULL DEFAULT 0,
        total_expenses DOUBLE PRECISION NOT NULL DEFAULT 0,
        expected_cash DOUBLE PRECISION NOT NULL DEFAULT 0,
        actual_cash DOUBLE PRECISION,
        difference DOUBLE PRECISION,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).run();
    console.log("[Migration] cash_drawer_summaries table created");
  } catch (error: any) {
    console.error("[Migration] Error creating cash_drawer_summaries table:", error.message);
  }
}

async function fetchSupabaseUserFromAccessToken(accessToken: string): Promise<{
  id: string;
  email?: string;
  user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
} | null> {
  const base = (
    process.env.SUPABASE_URL ??
    process.env.VITE_SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    ""
  )
    .trim()
    .replace(/\/$/, "");
  const anon = (
    process.env.SUPABASE_ANON_KEY ??
    process.env.VITE_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    ""
  ).trim();
  if (!base || !anon) return null;
  const r = await fetch(`${base}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anon,
    },
  });
  if (!r.ok) return null;
  return (await r.json()) as {
    id: string;
    email?: string;
    user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
  };
}

const REMEMBER_ME_MS =
  (Number(process.env.REMEMBER_ME_YEARS) || 5) * 365 * 864e5;
import { buildAdminWhatsappUrl } from "./notify";
import {
  FULL_MODULES_JSON,
  isPrimaryAdminUser,
  PRIMARY_ADMIN_SESSION_MS,
  SUBSCRIPTION_PERIOD_DAYS,
  SUPER_ADMIN_EMAIL,
} from "./admin-config";

/** وحدات التجربة المجانية (5 أيام) — بدون رادار التأشيرة */
const TRIAL_MODULE_IDS = new Set([
  "hr",
  "law",
  "lawyer",
  "acc",
  "public",
  "edu",
  "inventory",
  "members",
  "company",
  "academy",
  "gov",
  "legal_ai",
  "transport_logistics",
  "chat",
  "edu_print",
  "tools",
  "reminders",
]);

async function userHasActiveTrial(userId: string): Promise<boolean> {
  const u = (await db
    .prepare("SELECT trial_ends_at FROM users WHERE id = ?")
    .get(userId)) as { trial_ends_at: string | null } | undefined;
  if (!u?.trial_ends_at) return false;
  const t = new Date(u.trial_ends_at).getTime();
  return Number.isFinite(t) && t > Date.now();
}

const uploadDir = getUploadDir();
const tlUploadRoot = getTlUploadRoot();
const uploadTl = multer({
  dest: tlUploadRoot,
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const n = (file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const ok =
      mime.includes("pdf") ||
      mime.startsWith("image/") ||
      mime.includes("spreadsheet") ||
      mime.includes("excel") ||
      mime.includes("csv") ||
      n.endsWith(".pdf") ||
      n.endsWith(".jpg") ||
      n.endsWith(".jpeg") ||
      n.endsWith(".png") ||
      n.endsWith(".webp") ||
      n.endsWith(".xlsx") ||
      n.endsWith(".xls") ||
      n.endsWith(".csv");
    if (ok) cb(null, true);
    else cb(new Error("file_type"));
  },
});

/** GPT-4o vision — استخراج أصناف من صورة فاتورة / يدوي (يتطلب OPENAI_API_KEY) */
async function extractReceiptWithOpenAiVision(
  buffer: Buffer,
  mime: string
): Promise<{ product_name: string; quantity: number; unit_price: number }[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey?.trim()) throw new Error("no_key");
  let img = buffer;
  let mt = mime || "image/jpeg";
  try {
    img = await sharp(buffer)
      .rotate()
      .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer();
    mt = "image/jpeg";
  } catch {
    /* استخدام الأصل */
  }
  const b64 = img.toString("base64");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens: 4096,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Extract retail or handwritten inventory lines. Reply with JSON only: {"items":[{"product_name":string,"quantity":number,"unit_price":number}]}. quantity is integer >= 1. unit_price is numeric per unit.',
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Extract every product line: product name, quantity, and unit price.",
            },
            {
              type: "image_url",
              image_url: { url: `data:${mt};base64,${b64}`, detail: "high" },
            },
          ],
        },
      ],
    }),
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    throw new Error(errTxt || `openai_${res.status}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const raw = data.choices?.[0]?.message?.content ?? "{}";
  let parsed: { items?: unknown };
  try {
    parsed = JSON.parse(raw) as { items?: unknown };
  } catch {
    return [];
  }
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const out: { product_name: string; quantity: number; unit_price: number }[] = [];
  for (const row of items) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = String(r.product_name ?? r.name ?? "").trim();
    const qty = Math.max(1, Math.floor(Number(r.quantity ?? r.qty ?? 1) || 1));
    const price = Math.max(0, Number(r.unit_price ?? r.price ?? 0) || 0);
    if (name.length < 1) continue;
    out.push({ product_name: name, quantity: qty, unit_price: price });
  }
  return out;
}

const app = express();
app.use(vercelApiUrlRestore);
applySecurityMiddleware(app);
app.use(cors(createProductionCorsOptions()));

// Response logger for large responses (>50KB)
app.use(responseLogger);

// Custom domain middleware for Delivery Hub stores
app.use(customDomainMiddleware);

// Database initialization is handled in api/index.ts for Vercel serverless
// For local/Render, it's handled in the startup block at the bottom of this file

// Serve uploaded files statically
const uploadsDir = getUploadDir();
app.use('/uploads', express.static(uploadsDir, {
  setHeaders: (res, filepath) => {
    const ext = path.extname(filepath).toLowerCase();
    // Set proper headers for video streaming
    if (['.mp4'].includes(ext)) {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
    } else if (['.webm'].includes(ext)) {
      res.setHeader('Content-Type', 'video/webm');
      res.setHeader('Accept-Ranges', 'bytes');
    } else if (['.mov'].includes(ext)) {
      res.setHeader('Content-Type', 'video/quicktime');
      res.setHeader('Accept-Ranges', 'bytes');
    } else if (['.ogg'].includes(ext)) {
      res.setHeader('Content-Type', 'video/ogg');
      res.setHeader('Accept-Ranges', 'bytes');
    }
    // Set proper headers for images
    if (['.png'].includes(ext)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    } else if (['.jpg', '.jpeg'].includes(ext)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    } else if (['.webp'].includes(ext)) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    } else if (['.svg'].includes(ext)) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    } else if (['.gif'].includes(ext)) {
      res.setHeader('Content-Type', 'image/gif');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    }
  }
}));

/** يعمل بدون انتظار قاعدة البيانات — للتحقق أن السيرفر يستمع وأن البروكسي يصل */
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "smart-al-idara-pro" });
});

app.get("/api/health/db", async (_req, res, next) => {
  try {
    await db.prepare("SELECT 1 AS o").get();
    res.json({ ok: true, db: true });
  } catch (e) {
    next(e);
  }
});

const authOriginGuard = createAuthOriginGuard();
app.use("/api/auth", authOriginGuard);
app.use(express.json({ limit: "50mb" }));

// Register AI controller routes
import aiRouter from "./controllers/ai.controller";
app.use("/api/ai", aiRouter);

const upload = multer({ dest: uploadDir, limits: { fileSize: 8 * 1024 * 1024 } });
const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});
const uploadInternal = multer({
  dest: uploadDir,
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname ?? "").toLowerCase();
    const mime = String(file.mimetype ?? "").toLowerCase();
    const ok =
      mime.startsWith("image/") ||
      mime.includes("pdf") ||
      mime.includes("spreadsheet") ||
      mime.includes("excel") ||
      mime.includes("csv") ||
      mime.includes("word") ||
      mime.includes("text") ||
      mime.includes("zip") ||
      name.endsWith(".pdf") ||
      name.endsWith(".xlsx") ||
      name.endsWith(".xls") ||
      name.endsWith(".csv") ||
      name.endsWith(".doc") ||
      name.endsWith(".docx") ||
      name.endsWith(".txt") ||
      name.endsWith(".zip");
    if (ok) cb(null, true);
    else cb(new Error("file_type"));
  },
});

const MAX_DEVICES = 3;

async function authMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const h = req.headers.authorization;
    const token = h?.startsWith("Bearer ") ? h.slice(7) : null;
    if (!token) {
      res.status(401).json({ error: "غير مصرح" });
      return;
    }
    const p = verifyToken(token);
    if (!p) {
      res.status(401).json({ error: "جلسة منتهية" });
      return;
    }
    const rowOk = (await db.prepare("SELECT 1 AS o FROM users WHERE id = ?").get(p.sub)) as
      | { o: number }
      | undefined;
    if (!rowOk) {
      res.status(401).json({ error: "جلسة غير صالحة — أعد تسجيل الدخول", code: "SESSION_STALE" });
      return;
    }
    (req as express.Request & { userId: string; role: string }).userId = p.sub;
    (req as express.Request & { userId: string; role: string }).role = p.role;

    if (p.role !== "superadmin") {
      const urow = (await db
        .prepare("SELECT account_locked FROM users WHERE id = ?")
        .get(p.sub)) as { account_locked: number } | undefined;
      if (urow?.account_locked) {
        const path = req.path;
        const method = req.method;
        const allowed =
          path === "/api/me" ||
          path === "/api/subscription/request" ||
          path === "/api/subscription/status" ||
          path === "/api/visa/request-unlock" ||
          path === "/api/devices/remove" ||
          (path === "/api/support/messages" && (method === "GET" || method === "POST"));
        if (!allowed) {
          res.status(403).json({ error: "account_locked", code: "ACCOUNT_LOCKED" });
          return;
        }
      }
    }

    next();
  } catch (e) {
    next(e);
  }
}

export { authMiddleware };

async function platformSettingsEditor(req: express.Request, res: express.Response, next: express.NextFunction) {
  const role = (req as express.Request & { role: string }).role;
  if (role === "superadmin") {
    next();
    return;
  }
  const userId = (req as express.Request & { userId: string }).userId;
  const u = (await db.prepare("SELECT email, name FROM users WHERE id = ?").get(userId)) as
    | { email: string; name: string }
    | undefined;
  if (
    u &&
    (u.email?.trim().toLowerCase() === SUPER_ADMIN_EMAIL || isPrimaryAdminUser(u.email, u.name))
  ) {
    next();
    return;
  }
  res.status(403).json({ error: "صلاحيات المشرف العام فقط" });
}

function superAdminOnly(req: express.Request, res: express.Response, next: express.NextFunction) {
  const r = (req as express.Request & { role: string }).role;
  if (r !== "superadmin") {
    res.status(403).json({ error: "صلاحيات المشرف العام فقط" });
    return;
  }
  next();
}

app.post("/api/auth/register", authRegisterLimiter, async (req, res) => {
  const { email, password, name, deviceFingerprint, deviceLabel, referralCode, ref, startTrial } =
    req.body as {
      email?: string;
      password?: string;
      name?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      referralCode?: string;
      ref?: string;
      startTrial?: boolean;
    };
  const emailSafe = sanitizeEmail(email ?? "");
  const nameSafe = sanitizeUserDisplayName(name ?? "");
  if (!emailSafe || !password || !nameSafe) {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  if (password.length > 256) {
    res.status(400).json({ error: "كلمة المرور طويلة جداً" });
    return;
  }
  try {
    const id = randomUUID();
    const refRaw = String(referralCode ?? ref ?? "")
      .trim()
      .toUpperCase();
    let referredBy: string | null = null;
    if (refRaw.length > 0) {
      const refUser = await db
        .prepare("SELECT id FROM users WHERE referral_code = ? OR id = ?")
        .get(refRaw, refRaw) as { id: string } | undefined;
      if (refUser && refUser.id !== id) referredBy = refUser.id;
    }
    const code = await genReferralCode();
    const trialExplicitOff = startTrial === false;
    const trialIso = trialExplicitOff
      ? null
      : new Date(Date.now() + 5 * 86400000).toISOString();
    await db.prepare(
      `INSERT INTO users (id, email, password_hash, name, role, referred_by, referral_code, trial_ends_at, trial_balance) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?)`
    ).run(id, emailSafe, hashPassword(password), nameSafe, referredBy, code, trialIso, DEFAULT_TRIAL_BALANCE);
    if (deviceFingerprint) {
      await db.prepare(
        `INSERT INTO devices (id, user_id, fingerprint, label, last_seen) VALUES (?, ?, ?, ?, NOW())`
      ).run(randomUUID(), id, deviceFingerprint, deviceLabel ?? null);
    }

    // Create employee record for the new user
    const employeeId = randomUUID();
    await db.prepare(
      `INSERT INTO hr_employees (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())`
    ).run(employeeId, id, nameSafe);

    // Create default permissions for the new user
    const permissionsId = randomUUID();
    await db.prepare(
      `INSERT INTO permissions (id, employee_id, can_access_inventory, can_access_hr, can_access_delivery, can_access_transport_logistics, can_access_wedding_invitations, can_access_auto_real_estate, can_access_contracts, can_access_legal, can_access_ai, can_access_settings, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
    ).run(permissionsId, employeeId, true, true, true, true, true, true, true, true, true, true, false);

    const token = signToken({ sub: id, role: "user" });
    const emailLower = emailSafe;
    const waMsg = [
      "Smart Al-Idara Pro — تسجيل جديد",
      `البريد: ${emailLower}`,
      referredBy ? `بكود إحالة (مرجع)` : "",
      !trialExplicitOff ? "تجربة 5 أيام: مفعّلة" : "",
    ]
      .filter(Boolean)
      .join("\n");
    res.json({
      token,
      user: {
        id,
        email: emailLower,
        name: nameSafe,
        role: "user",
        referral_code: code,
        trial_ends_at: trialIso,
        account_locked: false,
        trial_balance: DEFAULT_TRIAL_BALANCE,
      },
      whatsappNotifyUrl: buildAdminWhatsappUrl(waMsg),
    });
  } catch {
    res.status(400).json({ error: "البريد مستخدم مسبقاً" });
  }
});

app.post("/api/auth/supabase-oauth", authSupabaseOauthLimiter, async (req, res) => {
  const { access_token, deviceFingerprint, deviceLabel, referralCode, ref, startTrial } = req.body as {
    access_token?: string;
    deviceFingerprint?: string;
    deviceLabel?: string;
    referralCode?: string;
    ref?: string;
    startTrial?: boolean;
  };
  if (!access_token?.trim()) {
    res.status(400).json({ error: "رمز الدخول ناقص" });
    return;
  }
  const sbUser = await fetchSupabaseUserFromAccessToken(access_token.trim());
  if (!sbUser) {
    res.status(401).json({ error: "فشل التحقق من جلسة Supabase" });
    return;
  }
  const emailRaw = sanitizeEmail(String(sbUser.email ?? ""));
  if (!emailRaw) {
    res.status(400).json({ error: "البريد غير متوفر من مزود التسجيل" });
    return;
  }
  const meta = sbUser.user_metadata ?? {};
  const name = sanitizeUserDisplayName(
    String(meta.full_name ?? meta.name ?? emailRaw.split("@")[0] ?? "مستخدم")
  ) || "مستخدم";

  let user = await db.prepare("SELECT * FROM users WHERE email = ?").get(emailRaw) as
    | {
        id: string;
        email: string;
        password_hash: string;
        name: string;
        role: string;
        whatsapp?: string | null;
        account_locked?: number;
        trial_balance?: number;
      }
    | undefined;

  if (!user) {
    const id = randomUUID();
    const refRaw = String(referralCode ?? ref ?? "")
      .trim()
      .toUpperCase();
    let referredBy: string | null = null;
    if (refRaw.length > 0) {
      const refUser = await db
        .prepare("SELECT id FROM users WHERE referral_code = ? OR id = ?")
        .get(refRaw, refRaw) as { id: string } | undefined;
      if (refUser && refUser.id !== id) referredBy = refUser.id;
    }
    const code = await genReferralCode();
    const trialExplicitOff = startTrial === false;
    const trialIso = trialExplicitOff
      ? null
      : new Date(Date.now() + 5 * 86400000).toISOString();
    try {
      await db.prepare(
        `INSERT INTO users (id, email, password_hash, name, role, referred_by, referral_code, trial_ends_at, trial_balance) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?)`
      ).run(id, emailRaw, hashPassword(randomUUID()), name, referredBy, code, trialIso, DEFAULT_TRIAL_BALANCE);
      user = await db.prepare("SELECT * FROM users WHERE id = ?").get(id) as typeof user;

      // Create employee record for the new user
      const employeeId = randomUUID();
      await db.prepare(
        `INSERT INTO hr_employees (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())`
      ).run(employeeId, id, name);

      // Create default permissions for the new user
      const permissionsId = randomUUID();
      await db.prepare(
        `INSERT INTO permissions (id, employee_id, can_access_inventory, can_access_hr, can_access_delivery, can_access_transport_logistics, can_access_wedding_invitations, can_access_auto_real_estate, can_access_contracts, can_access_legal, can_access_ai, can_access_settings, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
      ).run(permissionsId, employeeId, true, true, true, true, true, true, true, true, true, true, false);
    } catch (e) {
      console.error("[supabase-oauth insert]", e);
      res.status(500).json({ error: "تعذر إنشاء الحساب" });
      return;
    }
  }

  if (!user) {
    res.status(500).json({ error: "مستخدم غير موجود" });
    return;
  }

  const bypassDeviceLimit =
    user.role === "superadmin" ||
    user.email === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  if (deviceFingerprint) {
    const existing = await db
      .prepare("SELECT id FROM devices WHERE user_id = ? AND fingerprint = ?")
      .get(user.id, deviceFingerprint) as { id: string } | undefined;
    if (!existing) {
      if (!bypassDeviceLimit) {
        const count = await db
          .prepare("SELECT COUNT(*)::int as c FROM devices WHERE user_id = ?")
          .get(user.id) as { c: number };
        if (count.c >= MAX_DEVICES) {
          res.status(403).json({
            error: "تم تجاوز الحد الأقصى للأجهزة (3). اتصل بالدعم أو احذف جهازاً من الإعدادات.",
            code: "DEVICE_LIMIT",
          });
          return;
        }
      }
      await db.prepare(
        `INSERT INTO devices (id, user_id, fingerprint, label, last_seen) VALUES (?, ?, ?, ?, NOW())`
      ).run(randomUUID(), user.id, deviceFingerprint, deviceLabel ?? null);
    } else {
      await db.prepare(`UPDATE devices SET last_seen = NOW() WHERE id = ?`).run(existing.id);
    }
  }

  let sessionMs = (Number(process.env.JWT_EXPIRES_DAYS) || 365) * 864e5;
  if (bypassDeviceLimit) {
    sessionMs = PRIMARY_ADMIN_SESSION_MS;
  } else {
    sessionMs = REMEMBER_ME_MS;
  }
  const token = signToken({ sub: user.id, role: user.role }, { expiresInMs: sessionMs });
  const uFull = user as typeof user & { account_locked?: number; trial_balance?: number };
  const tb =
    typeof uFull.trial_balance === "number" && Number.isFinite(uFull.trial_balance)
      ? uFull.trial_balance
      : DEFAULT_TRIAL_BALANCE;
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      whatsapp: user.whatsapp ?? null,
      referral_code: (user as { referral_code?: string }).referral_code ?? null,
      trial_ends_at: (user as { trial_ends_at?: string | null }).trial_ends_at ?? null,
      account_locked: Boolean(uFull.account_locked),
      trial_balance: tb,
    },
  });
});

app.post("/api/auth/login", authLoginLimiter, async (req, res) => {
  const { email, password, deviceFingerprint, deviceLabel, rememberMe } = req.body as {
    email?: string;
    password?: string;
    deviceFingerprint?: string;
    deviceLabel?: string;
    rememberMe?: boolean;
  };
  const emailSafe = sanitizeEmail(email ?? "");
  console.log("[Login] Attempt for email:", emailSafe);

  if (!emailSafe || !password) {
    console.log("[Login] Missing email or password");
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }

  const user = await db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(emailSafe) as
    | {
        id: string;
        email: string;
        password_hash: string;
        name: string;
        role: string;
        whatsapp?: string | null;
      }
    | undefined;

  console.log("[Login] User found:", !!user);
  if (user) {
    console.log("[Login] Password hash format:", user.password_hash.substring(0, 30) + "...");
    const passwordValid = verifyPassword(password, user.password_hash);
    console.log("[Login] Password valid:", passwordValid);
  }

  // Fallback: Try Supabase Auth if Neon password verification fails
  if (!user || !verifyPassword(password, user.password_hash)) {
    console.log("[Login] Neon authentication failed, trying Supabase Auth fallback");
    try {
      const supabaseAuthResult = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': process.env.SUPABASE_ANON_KEY || '',
          'Authorization': `Bearer ${process.env.SUPABASE_ANON_KEY || ''}`
        },
        body: JSON.stringify({
          email: emailSafe,
          password: password
        })
      });

      if (supabaseAuthResult.ok) {
        const supabaseData = await supabaseAuthResult.json();
        if (supabaseData.access_token) {
          console.log("[Login] Supabase Auth successful, fetching user from Supabase");
          const supabaseUserResponse = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
            headers: {
              'Authorization': `Bearer ${supabaseData.access_token}`,
              'apikey': process.env.SUPABASE_ANON_KEY || ''
            }
          });
          await supabaseUserResponse.json();

          // Update Neon password hash with Supabase user data
          if (user) {
            console.log("[Login] Updating Neon password hash for user:", user.id);
            const newHash = hashPassword(password);
            await db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, user.id);
            console.log("[Login] Password hash updated in Neon");
          } else {
            console.log("[Login] User not found in Neon, cannot update password");
            res.status(401).json({ error: "بريد أو كلمة مرور خاطئة" });
            return;
          }

          // Continue with login (password is now valid after update)
          console.log("[Login] Authentication successful via Supabase fallback");
        } else {
          console.log("[Login] Supabase Auth failed: invalid credentials");
          res.status(401).json({ error: "بريد أو كلمة مرور خاطئة" });
          return;
        }
      } else {
        console.log("[Login] Supabase Auth failed");
        res.status(401).json({ error: "بريد أو كلمة مرور خاطئة" });
        return;
      }
    } catch (error) {
      console.error("[Login] Supabase Auth fallback error:", error);
      res.status(401).json({ error: "بريد أو كلمة مرور خاطئة" });
      return;
    }
  }

  // Update user online status and last active time
  await db.prepare(`
    UPDATE users 
    SET is_online = 1, last_active_at = NOW() 
    WHERE id = ?
  `).run(user.id);

  // Auto-create employee and permissions records if they don't exist
  try {
    const existingEmployee = await db
      .prepare("SELECT id FROM hr_employees WHERE user_id = ?")
      .get(user.id) as { id: string } | undefined;

    if (!existingEmployee) {
      console.log("[Login] Creating employee record for user:", user.id);
      const employeeId = randomUUID();
      await db.prepare(
        `INSERT INTO hr_employees (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())`
      ).run(employeeId, user.id, user.name);

      // Create default permissions
      const permissionsId = randomUUID();
      await db.prepare(
        `INSERT INTO permissions (id, employee_id, can_access_inventory, can_access_hr, can_access_delivery, can_access_transport_logistics, can_access_wedding_invitations, can_access_auto_real_estate, can_access_contracts, can_access_legal, can_access_ai, can_access_settings, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
      ).run(permissionsId, employeeId, true, true, true, true, true, true, true, true, true, true, false);
      console.log("[Login] Employee and permissions records created successfully");
    }
  } catch (error) {
    console.error("[Login] Error creating employee/permissions records:", error);
    // Don't fail login if this fails, just log the error
  }

  const bypassDeviceLimit =
    user.role === "superadmin" ||
    user.email === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  if (deviceFingerprint) {
    const existing = await db
      .prepare("SELECT id FROM devices WHERE user_id = ? AND fingerprint = ?")
      .get(user.id, deviceFingerprint) as { id: string } | undefined;
    if (!existing) {
      if (!bypassDeviceLimit) {
        const count = await db
          .prepare("SELECT COUNT(*)::int as c FROM devices WHERE user_id = ?")
          .get(user.id) as { c: number };
        if (count.c >= MAX_DEVICES) {
          res.status(403).json({
            error: "تم تجاوز الحد الأقصى للأجهزة (3). اتصل بالدعم أو احذف جهازاً من الإعدادات.",
            code: "DEVICE_LIMIT",
          });
          return;
        }
      }
      await db.prepare(
        `INSERT INTO devices (id, user_id, fingerprint, label, last_seen) VALUES (?, ?, ?, ?, NOW())`
      ).run(randomUUID(), user.id, deviceFingerprint, deviceLabel ?? null);
    } else {
      await db.prepare(`UPDATE devices SET last_seen = NOW() WHERE id = ?`).run(existing.id);
    }
  }

  let sessionMs = (Number(process.env.JWT_EXPIRES_DAYS) || 365) * 864e5;
  if (bypassDeviceLimit) {
    sessionMs = PRIMARY_ADMIN_SESSION_MS;
  } else if (rememberMe === true) {
    sessionMs = REMEMBER_ME_MS;
  }
  const token = signToken({ sub: user.id, role: user.role }, { expiresInMs: sessionMs });
  const uFull = user as typeof user & { account_locked?: number; trial_balance?: number };
  const tb =
    typeof uFull.trial_balance === "number" && Number.isFinite(uFull.trial_balance)
      ? uFull.trial_balance
      : DEFAULT_TRIAL_BALANCE;
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      whatsapp: user.whatsapp ?? null,
      account_locked: Boolean(uFull.account_locked),
      trial_balance: tb,
      referral_code: (user as { referral_code?: string }).referral_code ?? null,
      trial_ends_at: (user as { trial_ends_at?: string | null }).trial_ends_at ?? null,
    },
  });
});

/**
 * إعادة تعيين كلمة المرور - مؤقت للترحيل من Supabase
 * يتطلب ADMIN_BOOTSTRAP_KEY
 */
app.post("/api/auth/reset-password", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }
  const { email, newPassword } = req.body as { email?: string; newPassword?: string };
  if (!email || !newPassword) {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  const user = await db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (!user) {
    res.status(404).json({ error: "المستخدم غير موجود" });
    return;
  }
  const newHash = hashPassword(newPassword);
  await db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(newHash, email);
  res.json({ success: true, message: "تم إعادة تعيين كلمة المرور" });
});

/**
 * الحصول على قائمة الحسابات التي تحتاج إلى إعادة تعيين كلمة المرور
 * يتطلب ADMIN_BOOTSTRAP_KEY
 */
app.get("/api/auth/legacy-accounts", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }
  const users = await db.prepare("SELECT id, email, name, password_hash FROM users").all() as { id: string; email: string; name: string; password_hash: string }[];
  const legacyAccounts = users.filter(u => {
    const hash = u.password_hash;
    // Check for legacy formats (not scrypt salt:hash format)
    return !hash.includes(":") || (hash.length !== 161); // scrypt format is 32+1+128 = 161 chars
  });
  res.json({ accounts: legacyAccounts.map(u => ({ id: u.id, email: u.email, name: u.name, hashFormat: u.password_hash.substring(0, 30) + "..." })) });
});

/**
 * إعادة تعيين كلمة مرور لحساب معين (للمستخدمين الذين لا يستطيعون تسجيل الدخول بعد الترحيل)
 * يتطلب ADMIN_BOOTSTRAP_KEY
 */
app.post("/api/auth/reset-password-for-user", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }

  const { email, newPassword } = req.body as { email?: string; newPassword?: string };
  if (!email || !newPassword) {
    res.status(400).json({ error: "البريد الإلكتروني وكلمة المرور الجديدة مطلوبة" });
    return;
  }

  const user = await db.prepare("SELECT id, email FROM users WHERE email = ?").get(email) as { id: string; email: string } | undefined;
  if (!user) {
    res.status(404).json({ error: "المستخدم غير موجود" });
    return;
  }

  const newHash = hashPassword(newPassword);
  await db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(newHash, email);
  console.log(`[Auth] Password reset for user: ${email}`);
  res.json({ success: true, message: "تم إعادة تعيين كلمة المرور بنجاح" });
});

/**
 * إنشاء employee record و permissions record للمستخدمين الحاليين الذين ليس لديهم
 * يتطلب ADMIN_BOOTSTRAP_KEY
 */
app.post("/api/auth/fix-missing-employee-records", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }

  try {
    // Get all users without employee records
    const usersWithoutEmployee = await db.prepare(`
      SELECT u.id, u.email, u.name
      FROM users u
      LEFT JOIN hr_employees e ON u.id = e.user_id
      WHERE e.id IS NULL AND u.role != 'superadmin'
    `).all() as { id: string; email: string; name: string }[];

    console.log(`[Fix] Found ${usersWithoutEmployee.length} users without employee records`);

    let fixedCount = 0;
    for (const user of usersWithoutEmployee) {
      // Create employee record
      const employeeId = randomUUID();
      await db.prepare(
        `INSERT INTO hr_employees (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())`
      ).run(employeeId, user.id, user.name);

      // Create default permissions
      const permissionsId = randomUUID();
      await db.prepare(
        `INSERT INTO permissions (id, employee_id, can_access_inventory, can_access_hr, can_access_delivery, can_access_transport_logistics, can_access_wedding_invitations, can_access_auto_real_estate, can_access_contracts, can_access_legal, can_access_ai, can_access_settings, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
      ).run(permissionsId, employeeId, true, true, true, true, true, true, true, true, true, true, false);

      fixedCount++;
      console.log(`[Fix] Created employee and permissions for user: ${user.email}`);
    }

    res.json({
      success: true,
      message: `تم إصلاح ${fixedCount} حساب`,
      fixedCount
    });
  } catch (error) {
    console.error("[Fix] Error fixing missing employee records:", error);
    res.status(500).json({ error: "فشل في إصلاح الحسابات" });
  }
});

/**
 * فحص عزل الموظفين - مؤقت للتصحيح
 */
app.get("/api/debug/hr-employees", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }
  const employees = await db.prepare("SELECT id, user_id, name, employee_id FROM hr_employees ORDER BY created_at DESC LIMIT 30").all();
  const users = await db.prepare("SELECT id, email FROM users").all();
  const userMap = new Map(users.map((u: any) => [u.id, u.email]));
  const result = employees.map((e: any) => ({
    id: e.id,
    user_id: e.user_id,
    user_email: userMap.get(e.user_id) || "unknown",
    name: e.name,
    employee_id: e.employee_id
  }));
  res.json({ employees: result });
});

/**
 * تسجيل دخول المشرف بدون كلمة مرور — يتطلب تطابق ADMIN_BOOTSTRAP_KEY (الخادم فقط).
 * يُستدعى من المتصفح الموثوق عند تفعيل VITE_ADMIN_BOOTSTRAP_KEY.
 */
app.post("/api/auth/admin-bootstrap", authAdminBootstrapLimiter, async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }
  const user = await db
    .prepare("SELECT id, email, name, role, whatsapp, trial_balance FROM users WHERE email = ?")
    .get(SUPER_ADMIN_EMAIL) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        whatsapp: string | null;
        trial_balance?: number;
      }
    | undefined;
  if (!user || user.role !== "superadmin") {
    res.status(500).json({ error: "حساب المشرف غير جاهز" });
    return;
  }
  const token = signToken(
    { sub: user.id, role: user.role },
    { expiresInMs: PRIMARY_ADMIN_SESSION_MS }
  );
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      whatsapp: user.whatsapp ?? null,
      trial_balance:
        typeof user.trial_balance === "number" && Number.isFinite(user.trial_balance)
          ? user.trial_balance
          : DEFAULT_TRIAL_BALANCE,
    },
  });
});

/**
 * إعادة تعيين كلمة مرور لحساب معين (للمستخدمين الذين لا يستطيعون تسجيل الدخول بعد الترحيل)
 * يتطلب ADMIN_BOOTSTRAP_KEY
 */
app.post("/api/auth/reset-password-for-user", async (req, res) => {
  const expected = process.env.ADMIN_BOOTSTRAP_KEY?.trim();
  if (!expected || expected.length < 16) {
    res.status(404).json({ error: "غير مفعّل" });
    return;
  }
  const sent = (req.headers["x-admin-bootstrap"] as string | undefined)?.trim();
  if (sent !== expected) {
    res.status(403).json({ error: "مرفوض" });
    return;
  }

  const { email, newPassword } = req.body as { email?: string; newPassword?: string };
  if (!email || !newPassword) {
    res.status(400).json({ error: "البريد الإلكتروني وكلمة المرور الجديدة مطلوبة" });
    return;
  }

  const user = await db.prepare("SELECT id, email FROM users WHERE email = ?").get(email) as { id: string; email: string } | undefined;
  if (!user) {
    res.status(404).json({ error: "المستخدم غير موجود" });
    return;
  }

  const newHash = hashPassword(newPassword);
  await db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(newHash, email);
  console.log(`[Auth] Password reset for user: ${email}`);
  res.json({ success: true, message: "تم إعادة تعيين كلمة المرور بنجاح" });
});

app.get("/api/me", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const user = await db
    .prepare(
      `SELECT id, email, name, role, whatsapp, referral_code, trial_ends_at, visa_unlock_approved, visa_unlock_requested_at, account_locked, trial_balance FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        whatsapp: string | null;
        referral_code: string | null;
        trial_ends_at: string | null;
        visa_unlock_approved: number;
        visa_unlock_requested_at: string | null;
        account_locked: number;
        trial_balance?: number;
      }
    | undefined;
  if (!user) {
    res.status(401).json({ error: "المستخدم غير موجود", code: "USER_NOT_FOUND" });
    return;
  }
  const sub = await db
    .prepare(
      `SELECT id, plan_id, modules, payment_method, status, created_at, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    )
    .get(userId) as
    | {
        id: string;
        plan_id: string;
        modules: string;
        payment_method: string;
        status: string;
        created_at: string;
        ends_at: string | null;
      }
    | undefined;
  const devices = await db
    .prepare("SELECT id, fingerprint, label, last_seen FROM devices WHERE user_id = ?")
    .all(userId) as { id: string; fingerprint: string; label: string | null; last_seen: string }[];

  const isSuperAdmin =
    user.role === "superadmin" ||
    user.email === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  const maxDevices = isSuperAdmin ? 999 : MAX_DEVICES;

  const tb =
    typeof user.trial_balance === "number" && Number.isFinite(user.trial_balance)
      ? user.trial_balance
      : DEFAULT_TRIAL_BALANCE;

  res.json({
    user: { ...user, account_locked: Boolean(user.account_locked), trial_balance: tb },
    subscription: sub ?? null,
    devices,
    maxDevices,
  });
});

// Super Admin API endpoints to bypass RLS
// These endpoints allow Super Admin to manage all data across all users
app.get("/api/super-admin/inventory-products", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    // Get all inventory products (bypass RLS) - remove category column which may not exist, with pagination
    const products = await db
      .prepare(`SELECT id, user_id, name, sku, unit_price, stock_pieces, unit_kind, pieces_per_carton, image_url, updated_at FROM inventory_products ORDER BY name ASC LIMIT ? OFFSET ?`)
      .all(Number(limit), Number(offset));
    res.json(products);
  } catch (error) {
    console.error("[Super Admin] Error fetching inventory products:", error);
    res.status(500).json({ error: "Failed to fetch inventory products" });
  }
});

app.post("/api/super-admin/inventory-products", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const products = Array.isArray(req.body) ? req.body : [req.body];
    const insertedIds: string[] = [];
    const updatedIds: string[] = [];

    for (const product of products) {
      const { user_id, name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, unit_kind, cost_price, expiry_date, low_stock_alert } = product;
      
      if (!name || !user_id) {
        res.status(400).json({ error: "Missing required fields: name, user_id" });
        return;
      }
      
      // Check if product with same SKU or name already exists (UPSERT logic)
      const existingBySku = sku?.trim() 
        ? await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND sku = ?").get(user_id, sku.trim())
        : null;
      const existingByName = await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND name = ?").get(user_id, name.trim());
      const existingId = existingBySku?.id || existingByName?.id;
      
      if (existingId && typeof existingId === 'string') {
        // Update existing product
        await db.prepare(
          `UPDATE inventory_products 
           SET name = ?, sku = ?, retail_type = ?, pieces_per_carton = ?, unit_price = ?, stock_pieces = ?, 
               unit_kind = ?, cost_price = ?, expiry_date = ?, low_stock_alert = ?, updated_at = NOW()
           WHERE id = ? AND user_id = ?`
        ).run(name, sku || null, retail_type || 'retail', pieces_per_carton || 1, unit_price || 0, stock_pieces || 0, unit_kind || 'piece', cost_price || 0, expiry_date || null, low_stock_alert || 10, existingId, user_id);
        updatedIds.push(existingId);
      } else {
        // Insert new product
        const id = randomUUID();
        await db.prepare(
          `INSERT INTO inventory_products (id, user_id, name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, unit_kind, cost_price, expiry_date, low_stock_alert, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`
        ).run(id, user_id, name, sku || null, retail_type || 'retail', pieces_per_carton || 1, unit_price || 0, stock_pieces || 0, unit_kind || 'piece', cost_price || 0, expiry_date || null, low_stock_alert || 10);
        insertedIds.push(id);
      }
    }
    
    res.json({ 
      inserted: insertedIds, 
      updated: updatedIds,
      message: `Successfully created ${insertedIds.length} product(s) and updated ${updatedIds.length} product(s)` 
    });
  } catch (error) {
    console.error("[Super Admin] Error creating/updating inventory product(s):", error);
    console.error("[Super Admin] Error details:", error instanceof Error ? error.message : String(error));
    console.error("[Super Admin] Stack:", error instanceof Error ? error.stack : undefined);
    res.status(500).json({ error: "Failed to create/update inventory product(s)", details: error instanceof Error ? error.message : String(error) });
  }
});

app.put("/api/super-admin/inventory-products/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, unit_kind, cost_price, expiry_date, low_stock_alert } = req.body;
    
    if (!name) {
      res.status(400).json({ error: "Missing required field: name" });
      return;
    }
    
    await db.prepare(
      `UPDATE inventory_products 
       SET name = ?, sku = ?, retail_type = ?, pieces_per_carton = ?, unit_price = ?, stock_pieces = ?, 
           unit_kind = ?, cost_price = ?, expiry_date = ?, low_stock_alert = ?, updated_at = NOW()
       WHERE id = ?`
    ).run(name, sku || null, retail_type || 'retail', pieces_per_carton || 1, unit_price || 0, stock_pieces || 0, unit_kind || 'piece', cost_price || 0, expiry_date || null, low_stock_alert || 10, id);
    
    res.json({ message: "Product updated successfully" });
  } catch (error) {
    console.error("[Super Admin] Error updating inventory product:", error);
    res.status(500).json({ error: "Failed to update inventory product" });
  }
});

app.delete("/api/super-admin/inventory-products/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    
    await db.prepare(`DELETE FROM inventory_products WHERE id = ?`).run(id);
    
    res.json({ message: "Product deleted successfully" });
  } catch (error) {
    console.error("[Super Admin] Error deleting inventory product:", error);
    res.status(500).json({ error: "Failed to delete inventory product" });
  }
});

app.get("/api/super-admin/hr-employees", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    // Get all HR employees (bypass RLS) with pagination
    const employees = await db
      .prepare(`SELECT id, user_id, name, employee_id FROM hr_employees ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(Number(limit), Number(offset));
    res.json(employees);
  } catch (error) {
    console.error("[Super Admin] Error fetching HR employees:", error);
    res.status(500).json({ error: "Failed to fetch HR employees" });
  }
});

app.post("/api/super-admin/hr-employees", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { user_id, name, national_id, employee_id, work_number, role, salary, contract_type, contract_end, start_date, birth_date, marital_status, uniform_color, city, address, rib, bank_name } = req.body;

    if (!name || !user_id) {
      res.status(400).json({ error: "Missing required fields: name, user_id" });
      return;
    }

    const id = randomUUID();
    await db.prepare(
      `INSERT INTO hr_employees (id, user_id, name, national_id, employee_id, work_number, role, salary, contract_type, contract_end, start_date, birth_date, marital_status, uniform_color, city, address, rib, bank_name, created_at, updated_at, work_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), 0)`
    ).run(id, user_id, name, national_id || null, employee_id || null, work_number || null, role || null, salary || null, contract_type || null, contract_end || null, start_date || null, birth_date || null, marital_status || null, uniform_color || null, city || null, address || null, rib || null, bank_name || null);
    
    res.json({ id, message: "Employee created successfully" });
  } catch (error) {
    console.error("[Super Admin] Error creating HR employee:", error);
    res.status(500).json({ error: "Failed to create HR employee" });
  }
});

app.put("/api/super-admin/hr-employees/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, national_id, employee_id, work_number, role, salary, contract_type, contract_end, start_date, birth_date, marital_status, uniform_color, city, address, rib, bank_name } = req.body;
    
    if (!name) {
      res.status(400).json({ error: "Missing required field: name" });
      return;
    }
    
    await db.prepare(
      `UPDATE hr_employees 
       SET name = ?, national_id = ?, employee_id = ?, work_number = ?, role = ?, salary = ?, 
           contract_type = ?, contract_end = ?, start_date = ?, birth_date = ?, marital_status = ?, 
           uniform_color = ?, city = ?, address = ?, rib = ?, bank_name = ?, updated_at = NOW()
       WHERE id = ?`
    ).run(name, national_id || null, employee_id || null, work_number || null, role || null, salary || null, contract_type || null, contract_end || null, start_date || null, birth_date || null, marital_status || null, uniform_color || null, city || null, address || null, rib || null, bank_name || null, id);
    
    res.json({ message: "Employee updated successfully" });
  } catch (error) {
    console.error("[Super Admin] Error updating HR employee:", error);
    res.status(500).json({ error: "Failed to update HR employee" });
  }
});

app.delete("/api/super-admin/hr-employees/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    
    await db.prepare(`DELETE FROM hr_employees WHERE id = ?`).run(id);
    
    res.json({ message: "Employee deleted successfully" });
  } catch (error) {
    console.error("[Super Admin] Error deleting HR employee:", error);
    res.status(500).json({ error: "Failed to delete HR employee" });
  }
});

app.get("/api/super-admin/hr-absence-records", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { limit = 100, offset = 0 } = req.query;
    // Get all HR absence records (bypass RLS) - optimized columns with pagination
    const records = await db
      .prepare(`SELECT id, user_id, employee_id, from_date, to_date, reason, return_date, created_at FROM hr_absence_records ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(Number(limit), Number(offset));
    res.json(records);
  } catch (error) {
    console.error("[Super Admin] Error fetching HR absence records:", error);
    res.status(500).json({ error: "Failed to fetch HR absence records" });
  }
});

app.post("/api/super-admin/hr-absence-records", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { employee_id, from_date, to_date, reason, return_date, user_id } = req.body;
    
    if (!employee_id || !from_date || !to_date || !reason) {
      res.status(400).json({ error: "Missing required fields: employee_id, from_date, to_date, reason" });
      return;
    }
    
    const id = randomUUID();
    
    await db.prepare(`
      INSERT INTO hr_absence_records (id, employee_id, from_date, to_date, reason, return_date, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, employee_id, from_date, to_date, reason, return_date || null, user_id || null, new Date().toISOString());
    
    res.json({ id, employee_id, from_date, to_date, reason, return_date, user_id });
  } catch (error) {
    console.error("[Super Admin] Error creating HR absence record:", error);
    res.status(500).json({ error: "Failed to create HR absence record" });
  }
});

app.delete("/api/super-admin/hr-absence-records/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    
    await db.prepare(`DELETE FROM hr_absence_records WHERE id = ?`).run(id);
    
    res.json({ success: true });
  } catch (error) {
    console.error("[Super Admin] Error deleting HR absence record:", error);
    res.status(500).json({ error: "Failed to delete HR absence record" });
  }
});

app.get("/api/super-admin/shift-reports", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { limit = 100, offset = 0 } = req.query;
    // Get all shift reports (bypass RLS) - use actual columns from table
    const reports = await db
      .prepare(`SELECT id, user_id, shift_date, shift_group, start_time, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, created_at, updated_at FROM shift_reports ORDER BY shift_date DESC LIMIT ? OFFSET ?`)
      .all(Number(limit), Number(offset));
    res.json(reports);
  } catch (error) {
    console.error("[Super Admin] Error fetching shift reports:", error);
    res.status(500).json({ error: "Failed to fetch shift reports" });
  }
});

app.post("/api/super-admin/shift-reports", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { user_id, shift_date, shift_group, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, start_time } = req.body;
    
    if (!user_id || !shift_date || !shift_group) {
      res.status(400).json({ error: "Missing required fields: user_id, shift_date, shift_group" });
      return;
    }
    
    const id = randomUUID();
    
    // Safely handle all fields with proper null/undefined checks
    const customerName = customer_name !== null && customer_name !== undefined && customer_name !== "" ? String(customer_name) : null;
    const customerNumber = customer_number !== null && customer_number !== undefined && customer_number !== "" ? String(customer_number) : null;
    const weekValue = week !== null && week !== undefined && week !== "" ? String(week) : null;
    const operationsLog = operations_log !== null && operations_log !== undefined ? operations_log : [];
    const salesCount = sales_count !== null && sales_count !== undefined && !isNaN(Number(sales_count)) ? Number(sales_count) : 0;
    const stockAddCount = stock_add_count !== null && stock_add_count !== undefined && !isNaN(Number(stock_add_count)) ? Number(stock_add_count) : 0;
    const stockEditCount = stock_edit_count !== null && stock_edit_count !== undefined && !isNaN(Number(stock_edit_count)) ? Number(stock_edit_count) : 0;
    const totalOperations = total_operations !== null && total_operations !== undefined && !isNaN(Number(total_operations)) ? Number(total_operations) : 0;
    const startTime = start_time !== null && start_time !== undefined && start_time !== "" ? String(start_time) : new Date().toISOString();
    
    await db.prepare(
      `INSERT INTO shift_reports (id, user_id, shift_date, shift_group, start_time, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
    ).run(id, user_id, shift_date, shift_group, startTime, customerName, customerNumber, weekValue, JSON.stringify(operationsLog), salesCount, stockAddCount, stockEditCount, totalOperations);
    
    res.json({ id, message: "Shift report created successfully" });
  } catch (error) {
    console.error("[Super Admin] Error creating shift report:", error);
    res.status(500).json({ error: "Failed to create shift report", details: error instanceof Error ? error.message : String(error) });
  }
});

app.put("/api/super-admin/shift-reports/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    const { customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations } = req.body;
    
    await db.prepare(
      `UPDATE shift_reports 
       SET customer_name = ?, customer_number = ?, week = ?, operations_log = ?, 
           sales_count = ?, stock_add_count = ?, stock_edit_count = ?, total_operations = ?, updated_at = NOW()
       WHERE id = ?`
    ).run(customer_name || null, customer_number || null, week || null, JSON.stringify(operations_log || []), sales_count || 0, stock_add_count || 0, stock_edit_count || 0, total_operations || 0, id);
    
    res.json({ message: "Shift report updated successfully" });
  } catch (error) {
    console.error("[Super Admin] Error updating shift report:", error);
    res.status(500).json({ error: "Failed to update shift report" });
  }
});

app.delete("/api/super-admin/shift-reports/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    
    await db.prepare(`DELETE FROM shift_reports WHERE id = ?`).run(id);
    
    res.json({ message: "Shift report deleted successfully" });
  } catch (error) {
    console.error("[Super Admin] Error deleting shift report:", error);
    res.status(500).json({ error: "Failed to delete shift report" });
  }
});

// Super Admin Dashboard Analytics
app.get("/api/super-admin/analytics", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { period } = req.query; // 'all', 'today', 'week', 'month'

    // Total users
    const totalUsers = await pool.query("SELECT COUNT(*) as count FROM users WHERE role != 'superadmin'").then(r => r.rows[0].count);

    // Active stores (from delivery_hub_stores)
    const activeStores = await pool.query("SELECT COUNT(*) as count FROM delivery_hub_stores WHERE is_active = true").then(r => r.rows[0].count);

    // Total sales (from delivery_hub_orders - completed orders only)
    let dateFilter = "";
    if (period === 'today') {
      dateFilter = "AND DATE(created_at) = CURRENT_DATE";
    } else if (period === 'week') {
      dateFilter = "AND created_at >= NOW() - INTERVAL '7 days'";
    } else if (period === 'month') {
      dateFilter = "AND created_at >= NOW() - INTERVAL '30 days'";
    }

    const totalSales = await pool.query(`
      SELECT COALESCE(SUM(total), 0) as total
      FROM delivery_hub_orders
      WHERE status = 'completed' ${dateFilter}
    `).then(r => r.rows[0].total);

    // Total commissions pending
    const pendingCommissions = await pool.query(`
      SELECT COALESCE(SUM(platform_commission), 0) as total
      FROM affiliate_transactions
      WHERE status = 'pending' ${dateFilter}
    `).then(r => r.rows[0].total);

    // Sales by store (from delivery_hub_orders)
    const salesByStore = await pool.query(`
      SELECT dhs.name as store_name,
             dhs.user_id,
             COUNT(dho.id) as sales_count,
             COALESCE(SUM(dho.total), 0) as total_revenue
      FROM delivery_hub_stores dhs
      LEFT JOIN delivery_hub_orders dho ON dhs.id = dho.store_id AND dho.status = 'completed' ${dateFilter}
      WHERE dhs.is_active = true
      GROUP BY dhs.id, dhs.name, dhs.user_id
      ORDER BY total_revenue DESC
      LIMIT 10
    `).then(r => r.rows);

    // Recent transactions
    const recentTransactions = await pool.query(`
      SELECT at.id, at.transaction_type, at.amount, at.commission_amount, at.status, at.created_at,
             u.name as referral_user_name, u.email as referral_user_email,
             vs.store_name
      FROM affiliate_transactions at
      LEFT JOIN users u ON at.referral_user_id = u.id
      LEFT JOIN vendor_stores vs ON at.store_id = vs.id
      ORDER BY at.created_at DESC
      LIMIT 20
    `).then(r => r.rows);

    res.json({
      totalUsers,
      activeStores,
      totalSales,
      pendingCommissions,
      salesByStore,
      recentTransactions
    });
  } catch (error) {
    console.error("[Super Admin] Error fetching analytics:", error);
    res.status(500).json({ error: "Failed to fetch analytics" });
  }
});

// Delete commissions by period
app.delete("/api/super-admin/commissions/delete", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { period } = req.query; // 'all', 'today', 'week', 'month'

    let dateFilter = "";
    if (period === 'today') {
      dateFilter = "AND DATE(at.created_at) = CURRENT_DATE";
    } else if (period === 'week') {
      dateFilter = "AND at.created_at >= NOW() - INTERVAL '7 days'";
    } else if (period === 'month') {
      dateFilter = "AND at.created_at >= NOW() - INTERVAL '30 days'";
    }

    // First, calculate the amount to deduct from each store
    const affectedStores = await pool.query(`
      SELECT store_id,
             SUM(platform_commission) as total_platform,
             SUM(store_commission) as total_store
      FROM affiliate_transactions at
      WHERE at.status = 'approved' ${dateFilter}
      GROUP BY store_id
    `);

    // Delete the transactions
    const result = await pool.query(`
      DELETE FROM affiliate_transactions at
      WHERE at.status = 'approved' ${dateFilter}
    `);

    // Reset vendor store earnings by deducting the deleted amounts
    for (const store of affectedStores.rows) {
      await pool.query(`
        UPDATE vendor_stores
        SET platform_earnings = GREATEST(0, platform_earnings - $1),
            store_earnings = GREATEST(0, store_earnings - $2),
            updated_at = NOW()
        WHERE id = $3
      `, [store.total_platform || 0, store.total_store || 0, store.store_id]);
    }

    res.json({ success: true, deletedCount: result.rowCount });
  } catch (error) {
    console.error("[Super Admin] Error deleting commissions:", error);
    res.status(500).json({ error: "Failed to delete commissions" });
  }
});

// Delete single affiliate transaction
app.delete("/api/super-admin/affiliate-transactions/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { id } = req.params;

    // Get transaction details before deletion
    const transaction = await pool.query(
      "SELECT store_id, platform_commission, store_commission FROM affiliate_transactions WHERE id = $1",
      [id]
    );

    if (transaction.rows.length === 0) {
      res.status(404).json({ error: "Transaction not found" });
      return;
    }

    const tx = transaction.rows[0];

    // Delete transaction
    await pool.query("DELETE FROM affiliate_transactions WHERE id = $1", [id]);

    // Update vendor store earnings
    if (tx.store_id) {
      await pool.query(`
        UPDATE vendor_stores
        SET platform_earnings = GREATEST(0, platform_earnings - $1),
            store_earnings = GREATEST(0, store_earnings - $2),
            updated_at = NOW()
        WHERE id = $3
      `, [tx.platform_commission || 0, tx.store_commission || 0, tx.store_id]);
    }

    res.json({ success: true });
  } catch (error) {
    console.error("[Super Admin] Error deleting transaction:", error);
    res.status(500).json({ error: "Failed to delete transaction" });
  }
});

// Delete vendor store
app.delete("/api/super-admin/vendor-stores/:id", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { id } = req.params;

    await pool.query("DELETE FROM vendor_stores WHERE id = $1", [id]);

    res.json({ success: true });
  } catch (error) {
    console.error("[Super Admin] Error deleting vendor store:", error);
    res.status(500).json({ error: "Failed to delete vendor store" });
  }
});

// Vendor Store Management
app.get("/api/super-admin/vendor-stores", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { limit = 50, offset = 0 } = req.query;
    const stores = await pool.query(`
      SELECT vs.id, vs.user_id, vs.store_name, vs.store_url, vs.referral_code,
             vs.commission_rate, vs.commission_type, vs.commission_fixed_amount,
             vs.per_unit_commission, vs.platform_earnings, vs.store_earnings,
             vs.is_active, vs.created_at,
             u.name as owner_name,
             u.email as owner_email,
             (SELECT COUNT(*) FROM affiliate_transactions WHERE store_id = vs.id) as transaction_count,
             (SELECT COALESCE(SUM(store_commission), 0) FROM affiliate_transactions WHERE store_id = vs.id AND status = 'paid') as total_earned
      FROM vendor_stores vs
      LEFT JOIN users u ON vs.user_id = u.id
      ORDER BY vs.created_at DESC
      LIMIT $1 OFFSET $2
    `, [Number(limit), Number(offset)]).then(r => r.rows);
    res.json(stores);
  } catch (error) {
    console.error("[Super Admin] Error fetching vendor stores:", error);
    res.status(500).json({ error: "Failed to fetch vendor stores" });
  }
});

app.post("/api/super-admin/vendor-stores", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { user_id, store_name, store_url, commission_rate, commission_type, commission_fixed_amount, per_unit_commission, delivery_hub_store_id } = req.body;
    const referral_code = `REF-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
    const id = `vs-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    await pool.query(`
      INSERT INTO vendor_stores (id, user_id, store_name, store_url, referral_code, commission_rate, commission_type, commission_fixed_amount, per_unit_commission, delivery_hub_store_id, is_active, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, NOW(), NOW())
    `, [id, user_id, store_name, store_url, referral_code, commission_rate || 10.0, commission_type || 'percentage', commission_fixed_amount || 0, per_unit_commission || 0, delivery_hub_store_id || null]);

    res.json({ id, referral_code });
  } catch (error) {
    console.error("[Super Admin] Error creating vendor store:", error);
    res.status(500).json({ error: "Failed to create vendor store" });
  }
});

app.put("/api/super-admin/vendor-stores/:id/commission", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const pool = getPool();
    const { id } = req.params;
    const { commission_rate, commission_type, commission_fixed_amount, per_unit_commission } = req.body;

    await pool.query(`
      UPDATE vendor_stores
      SET commission_rate = COALESCE($1, commission_rate),
          commission_type = COALESCE($2, commission_type),
          commission_fixed_amount = COALESCE($3, commission_fixed_amount),
          per_unit_commission = COALESCE($4, per_unit_commission),
          updated_at = NOW()
      WHERE id = $5
    `, [commission_rate, commission_type, commission_fixed_amount, per_unit_commission, id]);

    res.json({ success: true });
  } catch (error) {
    console.error("[Super Admin] Error updating vendor store commission:", error);
    res.status(500).json({ error: "Failed to update commission" });
  }
});

// Affiliate Transactions Management
app.get("/api/super-admin/affiliate-transactions", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { status, store_id, limit = 50, offset = 0 } = req.query;
    let query = `
      SELECT at.id, at.transaction_type, at.amount, at.commission_amount, at.platform_commission,
             at.store_commission, at.status, at.created_at, at.store_id, at.referral_user_id,
             u.name as referral_user_name, u.email as referral_user_email,
             cu.name as customer_name, cu.email as customer_email,
             vs.store_name
      FROM affiliate_transactions at
      LEFT JOIN users u ON at.referral_user_id = u.id
      LEFT JOIN users cu ON at.customer_user_id = cu.id
      LEFT JOIN vendor_stores vs ON at.store_id = vs.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (status) {
      query += " AND at.status = ?";
      params.push(status);
    }
    if (store_id) {
      query += " AND at.store_id = ?";
      params.push(store_id);
    }

    query += " ORDER BY at.created_at DESC LIMIT ? OFFSET ?";
    params.push(Number(limit), Number(offset));

    const transactions = await db.prepare(query).all(...params);
    res.json(transactions);
  } catch (error) {
    console.error("[Super Admin] Error fetching affiliate transactions:", error);
    res.status(500).json({ error: "Failed to fetch affiliate transactions" });
  }
});

app.put("/api/super-admin/affiliate-transactions/:id/status", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    await db.prepare(`
      UPDATE affiliate_transactions
      SET status = ?, updated_at = NOW()
      WHERE id = ?
    `).run(status, id);

    res.json({ message: "Transaction status updated successfully" });
  } catch (error) {
    console.error("[Super Admin] Error updating transaction status:", error);
    res.status(500).json({ error: "Failed to update transaction status" });
  }
});

// Ads Control Endpoints
app.get("/api/super-admin/ads-settings", authMiddleware, platformSettingsEditor, async (_req, res) => {
  try {
    const adsEnabled = await db.prepare("SELECT value FROM app_settings WHERE key = 'ads_enabled'").get() as { value: string } | undefined;
    const adsenseCode = await db.prepare("SELECT value FROM app_settings WHERE key = 'adsense_code'").get() as { value: string } | undefined;

    res.json({
      ads_enabled: adsEnabled?.value === 'true',
      adsense_code: adsenseCode?.value || ''
    });
  } catch (error) {
    console.error("[Super Admin] Error fetching ads settings:", error);
    res.status(500).json({ error: "Failed to fetch ads settings" });
  }
});

app.put("/api/super-admin/ads-settings", authMiddleware, platformSettingsEditor, async (req, res) => {
  try {
    const { ads_enabled, adsense_code } = req.body;

    await db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ('ads_enabled', ?, NOW())
      ON CONFLICT (key) DO UPDATE SET value = ?, updated_at = NOW()
    `).run(ads_enabled ? 'true' : 'false', ads_enabled ? 'true' : 'false');

    await db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ('adsense_code', ?, NOW())
      ON CONFLICT (key) DO UPDATE SET value = ?, updated_at = NOW()
    `).run(adsense_code || '', adsense_code || '');

    res.json({ message: "Ads settings updated successfully" });
  } catch (error) {
    console.error("[Super Admin] Error updating ads settings:", error);
    res.status(500).json({ error: "Failed to update ads settings" });
  }
});

// Public endpoint to check if ads are enabled (for landing page)
app.get("/api/public/ads-enabled", async (_req, res) => {
  try {
    const adsEnabled = await db.prepare("SELECT value FROM app_settings WHERE key = 'ads_enabled'").get() as { value: string } | undefined;
    const adsenseCode = await db.prepare("SELECT value FROM app_settings WHERE key = 'adsense_code'").get() as { value: string } | undefined;

    res.json({
      enabled: adsEnabled?.value === 'true',
      adsense_code: adsenseCode?.value || ''
    });
  } catch (error) {
    console.error("[Public] Error fetching ads status:", error);
    res.json({ enabled: false, adsense_code: '' });
  }
});

// Logout endpoint - update user online status
app.post("/api/auth/logout", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    await db.prepare(`
      UPDATE users 
      SET is_online = 0, last_active_at = NOW() 
      WHERE id = ?
    `).run(userId);
    res.json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("[Logout] Error updating user status:", error);
    res.status(500).json({ error: "Failed to logout" });
  }
});

// Regular user shift reports endpoints
app.get("/api/shift-reports", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { limit = 20, offset = 0, date, shift_group } = req.query;
    console.log("[Server /api/shift-reports] Fetching reports for userId:", userId, "filters:", { date, shift_group });
    
    // Check cache first (include filters in cache key for accuracy)
    const cacheKey = `shift-reports:${userId}:${date || 'all'}:${shift_group || 'all'}`;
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
      return res.json(cached.data);
    }
    
    // Build WHERE clause with optional filters
    let whereClause = 'WHERE user_id = ?';
    const params: any[] = [userId];
    
    if (date) {
      whereClause += ' AND shift_date = ?';
      params.push(date);
    }
    
    if (shift_group) {
      whereClause += ' AND shift_group = ?';
      params.push(shift_group);
    }
    
    const reports = await db
      .prepare(`SELECT id, user_id, shift_date, shift_group, start_time, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, created_at, updated_at FROM shift_reports ${whereClause} ORDER BY shift_date DESC LIMIT ? OFFSET ?`)
      .all(...params, Number(limit), Number(offset));
    console.log("[Server /api/shift-reports] Found reports:", reports.length);
    
    // Cache the result
    const etag = cache.set(cacheKey, reports, 60000); // 60 seconds TTL
    
    res.setHeader('ETag', etag);
    res.json(reports);
  } catch (error) {
    console.error("[User] Error fetching shift reports:", error);
    res.status(500).json({ error: "Failed to fetch shift reports" });
  }
});

// Temporary endpoint to clear all shift reports (for testing only)
app.delete("/api/shift-reports/clear-all", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    console.log("[Server /api/shift-reports/clear-all] Clearing all reports for userId:", userId);
    const result = await db.prepare(`DELETE FROM shift_reports WHERE user_id = ?`).run(userId);
    console.log("[Server /api/shift-reports/clear-all] Deleted reports:", result.changes);
    res.json({ message: "Cleared all reports", deleted: result.changes });
  } catch (error) {
    console.error("[Server /api/shift-reports/clear-all] Error clearing reports:", error);
    res.status(500).json({ error: "Failed to clear reports" });
  }
});

// Temporary endpoint to delete ALL shift reports regardless of user (for testing only - DANGEROUS!)
app.delete("/api/shift-reports/delete-all-dangerous", authMiddleware, async (_req, res) => {
  try {
    console.log("[Server /api/shift-reports/delete-all-dangerous] DELETING ALL SHIFT REPORTS - DANGEROUS!");
    const result = await db.prepare(`DELETE FROM shift_reports`).run();
    console.log("[Server /api/shift-reports/delete-all-dangerous] Deleted ALL reports:", result.changes);
    res.json({ message: "DELETED ALL REPORTS - DANGEROUS!", deleted: result.changes });
  } catch (error) {
    console.error("[Server /api/shift-reports/delete-all-dangerous] Error:", error);
    res.status(500).json({ error: "Failed to delete all reports" });
  }
});

app.post("/api/shift-reports", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { shift_date, shift_group, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, start_time } = req.body;
    
    if (!shift_date || !shift_group) {
      res.status(400).json({ error: "Missing required fields: shift_date, shift_group" });
      return;
    }
    
    const id = randomUUID();
    
    // Safely handle all fields with proper null/undefined checks
    const customerName = customer_name !== null && customer_name !== undefined && customer_name !== "" ? String(customer_name) : null;
    const customerNumber = customer_number !== null && customer_number !== undefined && customer_number !== "" ? String(customer_number) : null;
    const weekValue = week !== null && week !== undefined && week !== "" ? String(week) : null;
    const operationsLog = operations_log !== null && operations_log !== undefined ? operations_log : [];
    const salesCount = sales_count !== null && sales_count !== undefined && !isNaN(Number(sales_count)) ? Number(sales_count) : 0;
    const stockAddCount = stock_add_count !== null && stock_add_count !== undefined && !isNaN(Number(stock_add_count)) ? Number(stock_add_count) : 0;
    const stockEditCount = stock_edit_count !== null && stock_edit_count !== undefined && !isNaN(Number(stock_edit_count)) ? Number(stock_edit_count) : 0;
    const totalOperations = total_operations !== null && total_operations !== undefined && !isNaN(Number(total_operations)) ? Number(total_operations) : 0;
    const startTime = start_time !== null && start_time !== undefined && start_time !== "" ? String(start_time) : new Date().toISOString();
    
    await db.prepare(
      `INSERT INTO shift_reports (id, user_id, shift_date, shift_group, start_time, customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
    ).run(id, userId, shift_date, shift_group, startTime, customerName, customerNumber, weekValue, JSON.stringify(operationsLog), salesCount, stockAddCount, stockEditCount, totalOperations);
    
    // Invalidate cache for this user
    cache.invalidate(`shift-reports:${userId}`);
    
    res.json({ id, message: "Shift report created successfully" });
  } catch (error) {
    console.error("[User] Error creating shift report:", error);
    res.status(500).json({ error: "Failed to create shift report", details: error instanceof Error ? error.message : String(error) });
  }
});

app.put("/api/shift-reports/:id", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { id } = req.params;
    const { customer_name, customer_number, week, operations_log, sales_count, stock_add_count, stock_edit_count, total_operations } = req.body;

    // Verify the report belongs to the user
    const report = await db.prepare(`SELECT user_id FROM shift_reports WHERE id = ?`).get(id);
    if (!report || (report as any).user_id !== userId) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    
    await db.prepare(
      `UPDATE shift_reports 
       SET customer_name = ?, customer_number = ?, week = ?, operations_log = ?, 
           sales_count = ?, stock_add_count = ?, stock_edit_count = ?, total_operations = ?, updated_at = NOW()
       WHERE id = ?`
    ).run(customer_name || null, customer_number || null, week || null, JSON.stringify(operations_log || []), sales_count || 0, stock_add_count || 0, stock_edit_count || 0, total_operations || 0, id);
    
    res.json({ message: "Shift report updated successfully" });
  } catch (error) {
    console.error("[User] Error updating shift report:", error);
    res.status(500).json({ error: "Failed to update shift report" });
  }
});

app.delete("/api/shift-reports/:id", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { id } = req.params;
    
    // Verify the report belongs to the user
    const report = await db.prepare(`SELECT user_id FROM shift_reports WHERE id = ?`).get(id);
    if (!report || (report as any).user_id !== userId) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    
    await db.prepare(`DELETE FROM shift_reports WHERE id = ?`).run(id);
    
    res.json({ message: "Shift report deleted successfully" });
  } catch (error) {
    console.error("[User] Error deleting shift report:", error);
    res.status(500).json({ error: "Failed to delete shift report" });
  }
});

const brandingSettingsKey = (uid: string) => `user_branding_${uid}`;

type StoredBranding = {
  companyName: string;
  activityType: string;
  logoDataUrl: string;
  socialWebsite: string;
  socialFacebook: string;
  socialInstagram: string;
  socialLinkedin: string;
  socialTwitter: string;
};

const emptyBranding = (): StoredBranding => ({
  companyName: "",
  activityType: "general",
  logoDataUrl: "",
  socialWebsite: "",
  socialFacebook: "",
  socialInstagram: "",
  socialLinkedin: "",
  socialTwitter: "",
});

async function getStoredBranding(userId: string): Promise<StoredBranding> {
  const row = (await db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(brandingSettingsKey(userId))) as { value: string } | undefined;
  if (!row?.value) return emptyBranding();
  try {
    const branding = JSON.parse(row.value) as Record<string, unknown>;
    return {
      companyName: String(branding.companyName ?? ""),
      activityType: String(branding.activityType ?? "general"),
      logoDataUrl: String(branding.logoDataUrl ?? ""),
      socialWebsite: String(branding.socialWebsite ?? ""),
      socialFacebook: String(branding.socialFacebook ?? ""),
      socialInstagram: String(branding.socialInstagram ?? ""),
      socialLinkedin: String(branding.socialLinkedin ?? ""),
      socialTwitter: String(branding.socialTwitter ?? ""),
    };
  } catch {
    return emptyBranding();
  }
}

app.get("/api/user/branding", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  res.json({ branding: await getStoredBranding(userId) });
});

app.put("/api/user/branding", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const prev = await getStoredBranding(userId);
  const b = req.body as {
    companyName?: string;
    activityType?: string;
    logoDataUrl?: string | null;
    socialWebsite?: string;
    socialFacebook?: string;
    socialInstagram?: string;
    socialLinkedin?: string;
    socialTwitter?: string;
  };
  const soc = (s: string | undefined) => (typeof s === "string" ? s.slice(0, 500) : "");
  const logoIn = typeof b.logoDataUrl === "string" ? b.logoDataUrl : undefined;
  const logoNext =
    logoIn !== undefined ? (logoIn.startsWith("data:image") ? logoIn : "") : prev.logoDataUrl;
  if (logoNext.length > 600_000) {
    res.status(400).json({ error: "الشعار كبير جداً" });
    return;
  }
  const payload = JSON.stringify({
    companyName:
      b.companyName !== undefined ? String(b.companyName).slice(0, 200) : prev.companyName,
    activityType:
      b.activityType !== undefined
        ? String(b.activityType).slice(0, 64)
        : prev.activityType,
    logoDataUrl: logoNext,
    socialWebsite: b.socialWebsite !== undefined ? soc(b.socialWebsite) : prev.socialWebsite,
    socialFacebook: b.socialFacebook !== undefined ? soc(b.socialFacebook) : prev.socialFacebook,
    socialInstagram: b.socialInstagram !== undefined ? soc(b.socialInstagram) : prev.socialInstagram,
    socialLinkedin: b.socialLinkedin !== undefined ? soc(b.socialLinkedin) : prev.socialLinkedin,
    socialTwitter: b.socialTwitter !== undefined ? soc(b.socialTwitter) : prev.socialTwitter,
  });
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`
  ).run(brandingSettingsKey(userId), payload);
  res.json({ ok: true });
});

app.get("/api/dashboard/financial-summary", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const lawyerC = (
    await db.prepare("SELECT COUNT(*)::int as c FROM lawyer_cases WHERE user_id = ?").get(userId) as { c: number }
  ).c;
  const accC = (
    await db.prepare("SELECT COUNT(*)::int as c FROM accountant_reports WHERE user_id = ?").get(userId) as { c: number }
  ).c;
  const invC = (
    await db.prepare("SELECT COUNT(*)::int as c FROM pos_invoices WHERE user_id = ?").get(userId) as { c: number }
  ).c;
  const docCount = lawyerC + accC + invC;

  const invoices = await db
    .prepare(
      "SELECT total, paid, created_at, lines_json FROM pos_invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 500"
    )
    .all(userId) as { total: number; paid: number; created_at: string; lines_json: string }[];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const hourAgo = Date.now() - 3600000;

  let todayRevenue = 0;
  let hourRevenue = 0;
  let todayProfit = 0;
  let hourProfit = 0;

  for (const inv of invoices) {
    const ts = new Date(inv.created_at).getTime();
    const total = Number(inv.total) || 0;
    if (ts >= startOfToday) todayRevenue += total;
    if (ts >= hourAgo) hourRevenue += total;

    let lineProfitSum = 0;
    try {
      const lines = JSON.parse(inv.lines_json) as { line_profit?: number }[];
      if (Array.isArray(lines)) {
        for (const line of lines) lineProfitSum += Number(line.line_profit) || 0;
      }
    } catch {
      /* ignore */
    }
    if (ts >= startOfToday) todayProfit += lineProfitSum;
    if (ts >= hourAgo) hourProfit += lineProfitSum;
  }

  const dayMs = 86400000;
  const chart: { day: string; revenue: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(startOfToday - i * dayMs);
    const d0 = d.getTime();
    const d1 = d0 + dayMs;
    let rev = 0;
    for (const inv of invoices) {
      const ts = new Date(inv.created_at).getTime();
      if (ts >= d0 && ts < d1) rev += Number(inv.total) || 0;
    }
    chart.push({
      day: d.toISOString().slice(0, 10),
      revenue: Math.round(rev * 100) / 100,
    });
  }

  res.json({
    docCount,
    todayRevenue: Math.round(todayRevenue * 100) / 100,
    hourRevenue: Math.round(hourRevenue * 100) / 100,
    todayNetProfit: Math.round(todayProfit * 100) / 100,
    hourNetProfit: Math.round(hourProfit * 100) / 100,
    salesCount: invC,
    chart,
  });
});

app.post("/api/devices/remove", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { deviceId } = req.body as { deviceId?: string };
  if (!deviceId) {
    res.status(400).json({ error: "معرف الجهاز مطلوب" });
    return;
  }
  const r = await db.prepare("DELETE FROM devices WHERE id = ? AND user_id = ?").run(deviceId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "الجهاز غير موجود" });
    return;
  }
  res.json({ ok: true });
});

/** Save user's custom AI API key with provider */
app.post("/api/user/ai-api-key", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { apiKey, provider } = req.body as { apiKey?: string; provider?: string };

  if (!apiKey || typeof apiKey !== "string") {
    res.status(400).json({ error: "مفتاح API مطلوب" });
    return;
  }

  if (apiKey.trim().length < 10) {
    res.status(400).json({ error: "مفتاح API غير صالح" });
    return;
  }

  // Auto-detect provider if not specified
  let detectedProvider = provider || 'gemini';
  if (!provider) {
    if (apiKey.startsWith('sk-')) {
      detectedProvider = 'openai';
    } else if (apiKey.startsWith('AIza')) {
      detectedProvider = 'gemini';
    } else if (apiKey.startsWith('gsk_')) {
      detectedProvider = 'groq';
    } else if (provider === 'pollinations') {
      detectedProvider = 'pollinations';
    }
  }

  try {
    await db.prepare("UPDATE users SET ai_api_key = ?, ai_provider = ? WHERE id = ?").run(
      apiKey.trim(), 
      detectedProvider, 
      userId
    );
    res.json({ success: true, provider: detectedProvider });
  } catch (error) {
    console.error("Error saving AI API key:", error);
    res.status(500).json({ error: "فشل حفظ مفتاح API" });
  }
});

/** Get user's custom AI API key (masked) and provider */
app.get("/api/user/ai-api-key", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;

  try {
    const user = await db.prepare("SELECT ai_api_key, ai_provider FROM users WHERE id = ?").get(userId) as
      | { ai_api_key: string | null; ai_provider: string | null }
      | undefined;

    if (!user) {
      res.status(404).json({ error: "المستخدم غير موجود" });
      return;
    }

    // Return masked key for security and provider
    const hasKey = user.ai_api_key && user.ai_api_key.trim().length > 0;
    const provider = user.ai_provider || 'gemini';
    res.json({ hasKey, provider });
  } catch (error) {
    console.error("Error getting AI API key:", error);
    res.status(500).json({ error: "فشل جلب مفتاح API" });
  }
});

/** Remove user's custom AI API key */
app.delete("/api/user/ai-api-key", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;

  try {
    await db.prepare("UPDATE users SET ai_api_key = NULL, ai_provider = 'gemini' WHERE id = ?").run(userId);
    res.json({ success: true });
  } catch (error) {
    console.error("Error removing AI API key:", error);
    res.status(500).json({ error: "فشل حذف مفتاح API" });
  }
});

/** Test user's AI API key */
app.post("/api/user/ai-api-key/test", authMiddleware, async (req, res) => {
  const { apiKey, provider } = req.body as { apiKey?: string; provider?: string };

  if (!apiKey || typeof apiKey !== "string") {
    res.status(400).json({ error: "مفتاح API مطلوب" });
    return;
  }

  const detectedProvider = provider || 
    (apiKey.startsWith('sk-') ? 'openai' : 
     apiKey.startsWith('AIza') ? 'gemini' : 
     apiKey.startsWith('gsk_') ? 'groq' : 
     apiKey.startsWith('hf_') ? 'huggingface' : 'gemini');

  try {
    if (detectedProvider === 'gemini') {
      // Test with Gemini API
      const { GoogleGenerativeAI } = await import("@google/generative-ai");
      const genAI = new GoogleGenerativeAI(apiKey.trim());
      const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
      const result = await model.generateContent("Test");
      const response = result.response;

      if (response) {
        res.json({ valid: true, message: "مفتاح Gemini صالح" });
      } else {
        res.status(400).json({ valid: false, error: "مفتاح Gemini غير صالح" });
      }
    } else if (detectedProvider === 'groq') {
      // Test with Groq API
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: 'Test' }],
          max_tokens: 10,
        }),
      });

      if (response.ok) {
        res.json({ valid: true, message: "مفتاح Groq صالح" });
      } else {
        const error = await response.json();
        res.status(400).json({ valid: false, error: `مفتاح Groq غير صالح: ${error.error?.message || 'Unknown error'}` });
      }
    } else if (detectedProvider === 'openai') {
      // Test with OpenAI API
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'Test' }],
          max_tokens: 10,
        }),
      });

      if (response.ok) {
        res.json({ valid: true, message: "مفتاح OpenAI صالح" });
      } else {
        const error = await response.json();
        res.status(400).json({ valid: false, error: `مفتاح OpenAI غير صالح: ${error.error?.message || 'Unknown error'}` });
      }
    } else if (detectedProvider === 'huggingface') {
      // HuggingFace keys are generally valid format-wise
      res.json({ valid: true, message: "مفتاح HuggingFace صالح (تنسيق)" });
    } else {
      res.status(400).json({ valid: false, error: "مزود غير مدعوم" });
    }
  } catch (error: any) {
    console.error("AI API key test error:", error);

    if (error?.status === 401 || error?.message?.includes("401")) {
      res.status(401).json({ valid: false, error: "مفتاح API غير صالح (401 Unauthorized)" });
    } else if (error?.status === 429 || error?.message?.includes("429")) {
      res.status(429).json({ valid: false, error: "مفتاح API نفذت حصته (429 Quota Exceeded)" });
    } else {
      res.status(400).json({ valid: false, error: "فشل اختبار مفتاح API" });
    }
  }
});

app.post(
  "/api/subscription/request",
  authMiddleware,
  upload.single("receipt"),
  async (req, res) => {
    const userId = (req as express.Request & { userId: string }).userId;
    const { plan_id, payment_method, modules, billing_period } = req.body as {
      plan_id?: string;
      payment_method?: string;
      modules?: string;
      billing_period?: string;
    };
    const file = req.file;
    if (!plan_id || !payment_method || !modules) {
      res.status(400).json({ error: "بيانات الاشتراك ناقصة" });
      return;
    }
    const allowed = ["bank_transfer", "wafacash", "cashplus", "recharge"];
    if (!allowed.includes(payment_method)) {
      res.status(400).json({ error: "طريقة دفع غير مدعومة" });
      return;
    }
    const bp = billing_period === "yearly" ? "yearly" : "monthly";
    const receiptPath = file ? file.path : null;
    const id = randomUUID();
    await db.prepare(
      `INSERT INTO subscriptions (id, user_id, plan_id, modules, payment_method, receipt_path, status, billing_period) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(id, userId, plan_id, modules, payment_method, receiptPath, bp);
    const u = await db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as { email: string } | undefined;
    const msg = [
      "Smart Al-Idara Pro — طلب اشتراك",
      `البريد: ${u?.email ?? ""}`,
      `الخطة: ${plan_id}`,
      `الفترة: ${bp === "yearly" ? "سنوي" : "شهري"}`,
      `طريقة الدفع: ${payment_method}`,
    ].join("\n");
    res.json({ ok: true, subscriptionId: id, whatsappNotifyUrl: buildAdminWhatsappUrl(msg) });
  }
);

/** طلب تفعيل رادار التأشيرة (Premium +100 درهم) — ينتظر موافقة الأدمن */
app.post("/api/visa/request-unlock", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const u = await db.prepare("SELECT email, name FROM users WHERE id = ?").get(userId) as
    | { email: string; name: string }
    | undefined;
  if (!u) {
    res.status(404).json({ error: "مستخدم غير موجود" });
    return;
  }
  await db.prepare(`UPDATE users SET visa_unlock_requested_at = NOW() WHERE id = ?`).run(userId);
  const id = randomUUID();
  await db.prepare(
    `INSERT INTO subscriptions (id, user_id, plan_id, modules, payment_method, receipt_path, status, billing_period) VALUES (?, ?, 'visa_premium', ?, 'bank_transfer', NULL, 'pending', 'yearly')`
  ).run(id, userId, JSON.stringify(["visa"]));
  const msg = [
    "Smart Al-Idara Pro — طلب Premium رادار التأشيرة (+100 درهم تقريباً)",
    `البريد: ${u.email}`,
    `الاسم: ${u.name}`,
    "يحتاج موافقة يدوية من لوحة الأدمن بعد الدفع.",
  ].join("\n");
  res.json({ ok: true, subscriptionId: id, whatsappNotifyUrl: buildAdminWhatsappUrl(msg) });
});

async function countApprovedReferrals(referrerId: string): Promise<number> {
  const row = (await db
    .prepare(
      `SELECT COUNT(DISTINCT u.id)::int AS c FROM users u
     INNER JOIN subscriptions s ON s.user_id = u.id AND s.status = 'approved'
     WHERE u.referred_by = ?`
    )
    .get(referrerId)) as { c: number };
  return Number(row?.c) || 0;
}

/** عند الوصول إلى 5 أو 10 إحالات مع اشتراك معتمد — طلب موافقة أدمن للمكافأة */
async function maybeCreateReferralReward(referrerId: string): Promise<string | null> {
  const c = await countApprovedReferrals(referrerId);
  const milestones: { n: number; tier: string; label: string }[] = [
    { n: 5, tier: "5", label: "3 أشهر مجانية (بعد موافقة الأدمن)" },
    { n: 10, tier: "10", label: "6 أشهر مجانية (بعد موافقة الأدمن)" },
  ];
  for (const m of milestones) {
    if (c < m.n) continue;
    const ex = await db
      .prepare("SELECT id FROM referral_rewards WHERE user_id = ? AND tier = ?")
      .get(referrerId, m.tier) as { id: string } | undefined;
    if (ex) continue;
    const rid = randomUUID();
    await db.prepare(`INSERT INTO referral_rewards (id, user_id, tier, status) VALUES (?, ?, ?, 'pending')`).run(
      rid,
      referrerId,
      m.tier
    );
    const refUser = await db.prepare(`SELECT email, name FROM users WHERE id = ?`).get(referrerId) as
      | { email: string; name: string }
      | undefined;
    return buildAdminWhatsappUrl(
      [
        "Smart Al-Idara Pro — عرض إحالة (للمراجعة)",
        `المُحيل: ${refUser?.email ?? ""} (${refUser?.name ?? ""})`,
        `عدد المشتركين المعتمدين عبر الإحالة: ${c}`,
        `المستوى: ${m.n} مشتركين — ${m.label}`,
        "يرجى المراجعة وإرسال التفاصيل لبريد الأدمن والموافقة من اللوحة.",
      ].join("\n")
    );
  }
  return null;
}

app.get("/api/subscription/status", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const sub = await db
    .prepare(
      `SELECT id, plan_id, modules, payment_method, status, created_at, reviewed_at, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    )
    .get(userId);
  res.json({ subscription: sub ?? null });
});

app.get("/api/admin/pending", authMiddleware, superAdminOnly, async (req, res) => {
  const { limit = 50, offset = 0 } = req.query;
  const rows = await db
    .prepare(
      `SELECT s.id, s.user_id, s.plan_id, s.modules, s.payment_method, s.status, s.created_at, s.reviewed_at, s.ends_at,
             u.email, u.name as user_name
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       WHERE s.status = 'pending'
       ORDER BY s.created_at ASC
       LIMIT ? OFFSET ?`
    )
    .all(Number(limit), Number(offset));
  res.json({ pending: rows });
});

app.post("/api/admin/approve/:subId", authMiddleware, superAdminOnly, async (req, res) => {
  const adminId = (req as express.Request & { userId: string }).userId;
  const subId = paramString(req.params.subId);
  const row = await db
    .prepare(
      `SELECT id, user_id, plan_id, modules, billing_period FROM subscriptions WHERE id = ? AND status = 'pending'`
    )
    .get(subId) as
    | {
        id: string;
        user_id: string;
        plan_id: string;
        modules: string;
        billing_period: string | null;
      }
    | undefined;
  if (!row) {
    res.status(404).json({ error: "طلب غير موجود أو تمت معالجته" });
    return;
  }
  const days =
    row.plan_id === "visa_premium" || row.billing_period === "yearly"
      ? 365
      : SUBSCRIPTION_PERIOD_DAYS;
  const endsAt = new Date(Date.now() + days * 86400000).toISOString();
  const unlockVisa =
    row.plan_id === "visa_premium" ||
    row.modules.includes('"visa"') ||
    row.plan_id === "libraries_plus" ||
    row.plan_id === "enterprises_schools";
  if (unlockVisa) {
    await db.prepare(`UPDATE users SET visa_unlock_approved = 1 WHERE id = ?`).run(row.user_id);
  }
  const r = await db
    .prepare(
      `UPDATE subscriptions SET status = 'approved', reviewed_at = NOW(), reviewed_by = ?, ends_at = ? WHERE id = ? AND status = 'pending'`
    )
    .run(adminId, endsAt, subId);
  if (r.changes === 0) {
    res.status(404).json({ error: "طلب غير موجود أو تمت معالجته" });
    return;
  }
  const refRow = await db.prepare(`SELECT referred_by FROM users WHERE id = ?`).get(row.user_id) as
    | { referred_by: string | null }
    | undefined;
  let referralNotifyUrl: string | undefined;
  if (refRow?.referred_by) {
    const u = await maybeCreateReferralReward(refRow.referred_by);
    if (u) referralNotifyUrl = u;
  }
  const userRow = await db.prepare(`SELECT email, name FROM users WHERE id = ?`).get(row.user_id) as
    | { email: string; name: string }
    | undefined;
  const adminMsg = [
    "Smart Al-Idara Pro — تأكيد اشتراك",
    `الطلب: ${subId}`,
    `الخطة: ${row.plan_id}`,
    `المستخدم: ${userRow?.email ?? row.user_id}`,
    `الفترة: ${row.billing_period ?? "monthly"}`,
  ].join("\n");
  const adminWhatsAppAckUrl = buildAdminWhatsappUrl(adminMsg);
  res.json({ ok: true, referralNotifyUrl, adminWhatsAppAckUrl });
});

app.get("/api/admin/referral-rewards", authMiddleware, superAdminOnly, async (req, res) => {
  const { limit = 50, offset = 0 } = req.query;
  const rewards = await db
    .prepare(
      `SELECT r.id, r.user_id, r.tier, r.status, r.created_at, u.email, u.name as user_name
       FROM referral_rewards r JOIN users u ON u.id = r.user_id
       WHERE r.status = 'pending' ORDER BY r.created_at ASC
       LIMIT ? OFFSET ?`
    )
    .all(Number(limit), Number(offset));
  res.json({ rewards });
});

app.post("/api/admin/referral-reward/approve/:rewardId", authMiddleware, superAdminOnly, async (req, res) => {
  const rewardId = paramString(req.params.rewardId);
  const rw = await db
    .prepare(`SELECT * FROM referral_rewards WHERE id = ? AND status = 'pending'`)
    .get(rewardId) as { id: string; user_id: string; tier: string } | undefined;
  if (!rw) {
    res.status(404).json({ error: "طلب غير موجود" });
    return;
  }
  const addDays = rw.tier === "10" ? 180 : rw.tier === "5" ? 90 : 30;
  const sub = await db
    .prepare(
      `SELECT id, ends_at FROM subscriptions WHERE user_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 1`
    )
    .get(rw.user_id) as { id: string; ends_at: string | null } | undefined;
  if (sub) {
    const baseMs = sub.ends_at ? new Date(sub.ends_at).getTime() : Date.now();
    const start = Math.max(baseMs, Date.now());
    const newEnd = new Date(start + addDays * 86400000).toISOString();
    await db.prepare(`UPDATE subscriptions SET ends_at = ? WHERE id = ?`).run(newEnd, sub.id);
  }
  await db.prepare(`UPDATE referral_rewards SET status = 'approved' WHERE id = ?`).run(rw.id);
  res.json({ ok: true });
});

app.post("/api/admin/reject/:subId", authMiddleware, superAdminOnly, async (req, res) => {
  const adminId = (req as express.Request & { userId: string }).userId;
  const subId = paramString(req.params.subId);
  const r = await db
    .prepare(
      `UPDATE subscriptions SET status = 'rejected', reviewed_at = NOW(), reviewed_by = ? WHERE id = ? AND status = 'pending'`
    )
    .run(adminId, subId);
  if (r.changes === 0) {
    res.status(404).json({ error: "طلب غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.get("/api/admin/users", authMiddleware, superAdminOnly, async (req, res) => {
  const { limit = 100, offset = 0 } = req.query;
  const users = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.created_at, u.trial_ends_at, u.account_locked,
        u.is_online, u.last_active_at,
        s.plan_id, s.status AS sub_status, s.ends_at AS sub_ends_at, s.payment_method
       FROM users u
       LEFT JOIN subscriptions s ON s.id = (
         SELECT id FROM subscriptions WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1
       )
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(Number(limit), Number(offset));
  res.json({ users });
});

app.post("/api/admin/users/:targetUserId/locked", authMiddleware, superAdminOnly, async (req, res) => {
  const adminId = (req as express.Request & { userId: string }).userId;
  const targetUserId = paramString(req.params.targetUserId);
  const locked = Boolean((req.body as { locked?: boolean }).locked);
  if (targetUserId === adminId) {
    res.status(400).json({ error: "cannot_lock_self" });
    return;
  }
  const target = await db.prepare("SELECT role FROM users WHERE id = ?").get(targetUserId) as
    | { role: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  if (target.role === "superadmin") {
    res.status(400).json({ error: "cannot_lock_admin" });
    return;
  }
  await db.prepare("UPDATE users SET account_locked = ? WHERE id = ?").run(locked ? 1 : 0, targetUserId);
  res.json({ ok: true });
});

app.post(
  "/api/admin/users/:targetUserId/reset-devices",
  authMiddleware,
  superAdminOnly,
  async (req, res) => {
    const adminId = (req as express.Request & { userId: string }).userId;
    const targetUserId = paramString(req.params.targetUserId);
    if (targetUserId === adminId) {
      res.status(400).json({ error: "cannot_reset_self" });
      return;
    }
    const target = await db.prepare("SELECT id, role FROM users WHERE id = ?").get(targetUserId) as
      | { id: string; role: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (target.role === "superadmin") {
      res.status(400).json({ error: "cannot_modify_superadmin" });
      return;
    }
    await db.prepare("DELETE FROM devices WHERE user_id = ?").run(targetUserId);
    res.json({ ok: true });
  }
);

app.delete(
  "/api/admin/users/:targetUserId",
  authMiddleware,
  superAdminOnly,
  async (req, res) => {
    const adminId = (req as express.Request & { userId: string }).userId;
    const targetUserId = paramString(req.params.targetUserId);
    if (targetUserId === adminId) {
      res.status(400).json({ error: "cannot_delete_self" });
      return;
    }
    const target = await db.prepare("SELECT id, role FROM users WHERE id = ?").get(targetUserId) as
      | { id: string; role: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: "user_not_found" });
      return;
    }
    if (target.role === "superadmin") {
      res.status(400).json({ error: "cannot_delete_superadmin" });
      return;
    }
    // Delete user and all related data
    await db.prepare("DELETE FROM devices WHERE user_id = ?").run(targetUserId);
    await db.prepare("DELETE FROM subscriptions WHERE user_id = ?").run(targetUserId);
    await db.prepare("DELETE FROM users WHERE id = ?").run(targetUserId);
    res.json({ ok: true });
  }
);

/** يدوي: اشتراك «نشط» (معتمد + تاريخ انتهاء في المستقبل) أو «منتهٍ» (معتمد + انتهى) — تخزين محلي فقط */
app.post(
  "/api/admin/users/:targetUserId/subscription-access",
  authMiddleware,
  superAdminOnly,
  async (req, res) => {
    const adminId = (req as express.Request & { userId: string }).userId;
    const targetUserId = paramString(req.params.targetUserId);
    const mode = (req.body as { mode?: string }).mode;
    if (mode !== "active" && mode !== "expired") {
      res.status(400).json({ error: "invalid_mode" });
      return;
    }
    const target = await db.prepare("SELECT id, role FROM users WHERE id = ?").get(targetUserId) as
      | { id: string; role: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (target.role === "superadmin") {
      res.status(400).json({ error: "cannot_modify_superadmin" });
      return;
    }
    const sub = await db
      .prepare(
        `SELECT id FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
      )
      .get(targetUserId) as { id: string } | undefined;

    const nowMs = Date.now();
    const endsIso =
      mode === "active"
        ? new Date(nowMs + SUBSCRIPTION_PERIOD_DAYS * 86400000).toISOString()
        : new Date(nowMs - 86400000).toISOString();

    if (sub) {
      await db.prepare(
        `UPDATE subscriptions SET status = 'approved', ends_at = ?, reviewed_at = NOW(), reviewed_by = ? WHERE id = ?`
      ).run(endsIso, adminId, sub.id);
    } else {
      const sid = randomUUID();
      await db.prepare(
        `INSERT INTO subscriptions (id, user_id, plan_id, modules, payment_method, status, reviewed_at, reviewed_by, ends_at)
         VALUES (?, ?, 'full_management', ?, 'admin_manual', 'approved', NOW(), ?, ?)`
      ).run(sid, targetUserId, FULL_MODULES_JSON, adminId, endsIso);
    }
    res.json({ ok: true });
  }
);

app.get("/api/admin/subscription-stats", authMiddleware, superAdminOnly, async (_req, res) => {
  const rows = await db
    .prepare(`SELECT ends_at FROM subscriptions WHERE status = 'approved'`)
    .all() as { ends_at: string | null }[];
  const now = Date.now();
  let activeSubscriptions = 0;
  let expiredSubscriptions = 0;
  for (const r of rows) {
    const t = r.ends_at ? new Date(r.ends_at).getTime() : 0;
    if (Number.isFinite(t) && t > now) activeSubscriptions++;
    else expiredSubscriptions++;
  }
  const trialRow = await db
    .prepare(
      `SELECT COUNT(*)::int AS c FROM users WHERE trial_ends_at IS NOT NULL AND trial_ends_at > NOW()`
    )
    .get() as { c: number };
  res.json({
    activeSubscriptions,
    expiredSubscriptions,
    activeTrials: trialRow.c,
  });
});

app.get("/api/admin/support/inbox", authMiddleware, superAdminOnly, async (req, res) => {
  const { limit = 50, offset = 0 } = req.query;
  const messages = await db
    .prepare(
      `SELECT m.id, m.user_id, m.from_admin, m.body, m.created_at, u.email, u.name AS user_name
       FROM support_messages m
       JOIN users u ON u.id = m.user_id
       ORDER BY m.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(Number(limit), Number(offset));
  res.json({ messages });
});

app.post("/api/admin/support/reply", authMiddleware, superAdminOnly, async (req, res) => {
  const { userId, body } = req.body as { userId?: string; body?: string };
  const uid = typeof userId === "string" ? userId.trim() : "";
  const text = typeof body === "string" ? body.trim() : "";
  if (!uid || !text || text.length > 8000) {
    res.status(400).json({ error: "invalid" });
    return;
  }
  const exists = await db.prepare("SELECT id FROM users WHERE id = ?").get(uid) as { id: string } | undefined;
  if (!exists) {
    res.status(404).json({ error: "user_not_found" });
    return;
  }
  const id = randomUUID();
  await db.prepare(`INSERT INTO support_messages (id, user_id, from_admin, body) VALUES (?, ?, 1, ?)`).run(
    id,
    uid,
    text
  );
  res.json({ ok: true, id });
});

app.get("/api/support/messages", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const messages = await db
    .prepare(
      `SELECT id, from_admin, body, created_at FROM support_messages WHERE user_id = ? ORDER BY created_at ASC`
    )
    .all(userId);
  res.json({ messages });
});

app.post("/api/support/messages", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const text = String((req.body as { body?: string }).body ?? "").trim();
  if (!text || text.length > 8000) {
    res.status(400).json({ error: "invalid_message" });
    return;
  }
  const id = randomUUID();
  await db.prepare(`INSERT INTO support_messages (id, user_id, from_admin, body) VALUES (?, ?, 0, ?)`).run(
    id,
    userId,
    text
  );
  res.json({ ok: true, id });
});

app.get("/api/internal/messages", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const messages = await db
    .prepare(
      `SELECT id, from_admin, body, attachment_name, attachment_path, created_at
       FROM internal_chat_messages
       WHERE user_id = ?
       ORDER BY created_at ASC`
    )
    .all(userId);
  res.json({
    messages: messages.map((m) => ({
      ...m,
      attachment_url: m.attachment_path ? `/api/internal/attachments/${m.id}` : null,
    })),
  });
});

app.post(
  "/api/internal/messages",
  authMiddleware,
  uploadInternal.single("attachment"),
  async (req, res) => {
    const userId = (req as express.Request & { userId: string }).userId;
    const text = String((req.body as { body?: string }).body ?? "").trim();
    const file = req.file;
    if (!text && !file) {
      res.status(400).json({ error: "invalid_message" });
      return;
    }
    if (text.length > 8000) {
      res.status(400).json({ error: "invalid_message" });
      return;
    }
    const id = randomUUID();
    await db
      .prepare(
        `INSERT INTO internal_chat_messages (id, user_id, from_admin, body, attachment_name, attachment_path)
         VALUES (?, ?, 0, ?, ?, ?)`
      )
      .run(id, userId, text || null, file?.originalname ?? null, file?.path ?? null);
    res.json({ ok: true, id });
  }
);

app.get("/api/internal/attachments/:messageId", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const messageId = String(req.params.messageId ?? "").trim();
  if (!messageId) {
    res.status(400).json({ error: "invalid_message_id" });
    return;
  }
  const msg = await db
    .prepare(
      `SELECT attachment_name, attachment_path FROM internal_chat_messages WHERE id = ? AND user_id = ?`
    )
    .get(messageId, userId) as { attachment_name?: string | null; attachment_path?: string | null } | undefined;
  if (!msg || !msg.attachment_path) {
    res.status(404).json({ error: "attachment_not_found" });
    return;
  }
  const filePath = msg.attachment_path;
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "attachment_not_found" });
    return;
  }
  const attachmentName = msg.attachment_name ?? "attachment";
  res.setHeader("Content-Disposition", `attachment; filename="${attachmentName.replace(/"/g, "\"")}"`);
  res.sendFile(filePath);
});

/** تجميع مبيعات المخزون (pos_invoices) عبر كل المستخدمين — يطابق منطق /dashboard/financial-summary */
app.get("/api/admin/sales-analytics", authMiddleware, superAdminOnly, async (req, res) => {
  const { limit = 100, offset = 0 } = req.query;
  const invoices = await db
    .prepare(
      "SELECT total, paid, created_at, lines_json FROM pos_invoices ORDER BY created_at DESC LIMIT ? OFFSET ?"
    )
    .all(Number(limit), Number(offset)) as { total: number; paid: number; created_at: string; lines_json: string }[];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const hourAgo = Date.now() - 3600000;

  let todayRevenue = 0;
  let hourRevenue = 0;
  let todayProfit = 0;
  let hourProfit = 0;

  for (const inv of invoices) {
    const ts = new Date(inv.created_at).getTime();
    const total = Number(inv.total) || 0;
    if (ts >= startOfToday) todayRevenue += total;
    if (ts >= hourAgo) hourRevenue += total;

    let lineProfitSum = 0;
    try {
      const lines = JSON.parse(inv.lines_json) as { line_profit?: number }[];
      if (Array.isArray(lines)) {
        for (const line of lines) lineProfitSum += Number(line.line_profit) || 0;
      }
    } catch {
      /* ignore */
    }
    if (ts >= startOfToday) todayProfit += lineProfitSum;
    if (ts >= hourAgo) hourProfit += lineProfitSum;
  }

  const dayMs = 86400000;
  const chart: { day: string; revenue: number; profit: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(startOfToday - i * dayMs);
    const d0 = d.getTime();
    const d1 = d0 + dayMs;
    let rev = 0;
    let prof = 0;
    for (const inv of invoices) {
      const ts = new Date(inv.created_at).getTime();
      if (ts < d0 || ts >= d1) continue;
      rev += Number(inv.total) || 0;
      try {
        const lines = JSON.parse(inv.lines_json) as { line_profit?: number }[];
        if (Array.isArray(lines)) {
          for (const line of lines) prof += Number(line.line_profit) || 0;
        }
      } catch {
        /* ignore */
      }
    }
    chart.push({
      day: d.toISOString().slice(0, 10),
      revenue: Math.round(rev * 100) / 100,
      profit: Math.round(prof * 100) / 100,
    });
  }

  res.json({
    invoiceCount: invoices.length,
    todayRevenue: Math.round(todayRevenue * 100) / 100,
    hourRevenue: Math.round(hourRevenue * 100) / 100,
    todayNetProfit: Math.round(todayProfit * 100) / 100,
    hourNetProfit: Math.round(hourProfit * 100) / 100,
    salesCount: invoices.length,
    chart,
  });
});

app.get("/api/hr/employees", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const rows = await db.prepare(
    "SELECT id, user_id, employee_id, name, work_number, national_id, role, salary, work_days, contract_type, contract_end, start_date, birth_date, marital_status, uniform_color, city, address, rib, bank_name, created_at FROM hr_employees WHERE user_id = ?"
  ).all(userId);
  console.log("[HR] Employees for user:", userId, "Count:", rows.length);
  res.json({ employees: rows });
});

app.post("/api/hr/employees", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const b = req.body as {
    name: string;
    employee_id?: string;
    work_number?: string;
    national_id?: string;
    role?: string;
    salary?: number;
    work_days?: number;
    contract_type?: string;
    contract_end?: string | null;
    start_date?: string;
    birth_date?: string;
    marital_status?: string;
    uniform_color?: string;
    city?: string;
    address?: string;
    rib?: string;
    bank_name?: string;
  };
  
  if (!b.name) {
    res.status(400).json({ error: "الاسم مطلوب" });
    return;
  }
  
  const id = randomUUID();
  try {
    await db.prepare(
      `INSERT INTO hr_employees (
        id, user_id, name, employee_id, work_number, national_id, role, salary, work_days, contract_type, contract_end,
        start_date, birth_date, marital_status, uniform_color, city, address, rib, bank_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      userId,
      b.name,
      b.employee_id ?? null,
      b.work_number ?? b.employee_id ?? null,
      b.national_id ?? null,
      b.role ?? null,
      b.salary ?? null,
      Number(b.work_days ?? 0) || 0,
      b.contract_type ?? null,
      b.contract_end ?? null,
      b.start_date ?? null,
      b.birth_date ?? null,
      b.marital_status ?? null,
      b.uniform_color ?? null,
      b.city ?? null,
      b.address ?? null,
      b.rib ?? null,
      b.bank_name ?? null
    );
    res.json({ id });
  } catch (error) {
    console.error("[HR] Error creating employee:", error);
    res.status(500).json({ error: "فشل حفظ الموظف" });
  }
});

app.patch("/api/hr/employees/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const b = req.body as {
    name: string;
    employee_id: string;
    work_number?: string;
    national_id?: string;
    role: string;
    salary: number;
    work_days?: number;
    contract_type: string;
    contract_end?: string | null;
    start_date?: string;
    birth_date?: string;
    marital_status?: string;
    uniform_color?: string;
    city?: string;
    address?: string;
    rib?: string;
    bank_name?: string;
  };
  const r = await db
    .prepare(
      `UPDATE hr_employees
       SET name = ?, employee_id = ?, work_number = ?, national_id = ?, role = ?, salary = ?, work_days = ?, contract_type = ?, contract_end = ?,
           start_date = ?, birth_date = ?, marital_status = ?, uniform_color = ?, city = ?, address = ?, rib = ?, bank_name = ?
       WHERE id = ? AND user_id = ?`
    )
    .run(
      b.name,
      b.employee_id,
      b.work_number ?? b.employee_id,
      b.national_id ?? "",
      b.role,
      b.salary,
      Number(b.work_days ?? 0) || 0,
      b.contract_type,
      b.contract_end ?? null,
      b.start_date ?? "",
      b.birth_date ?? "",
      b.marital_status ?? "",
      b.uniform_color ?? "",
      b.city ?? "",
      b.address ?? "",
      b.rib ?? "",
      b.bank_name ?? "",
      id,
      userId
    );
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.delete("/api/hr/employees/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  
  // Delete employee's permissions first
  try {
    await db.prepare("DELETE FROM permissions WHERE employee_id = ?").run(id);
  } catch (permErr) {
    // Don't fail if permissions table doesn't exist or other error
    console.error("[HR] Error deleting permissions:", permErr);
  }
  
  const r = await db.prepare("DELETE FROM hr_employees WHERE id = ? AND user_id = ?").run(id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

// HR Absence Records endpoints for regular users
app.get("/api/hr/absence-records", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { limit = 50, offset = 0 } = req.query;
  const rows = await db.prepare("SELECT id, user_id, employee_id, from_date, to_date, reason, return_date, created_at FROM hr_absence_records WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?").all(userId, Number(limit), Number(offset));
  res.json({ records: rows });
});

app.post("/api/hr/absence-records", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { employee_id, from_date, to_date, reason, return_date } = req.body;
  const id = randomUUID();
  await db.prepare(`
    INSERT INTO hr_absence_records (id, employee_id, from_date, to_date, reason, return_date, user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, employee_id, from_date, to_date, reason, return_date || null, userId, new Date().toISOString());
  res.json({ id, employee_id, from_date, to_date, reason, return_date, user_id: userId });
});

app.delete("/api/hr/absence-records/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const r = await db.prepare("DELETE FROM hr_absence_records WHERE id = ? AND user_id = ?").run(id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

// HR Permissions endpoints
app.get("/api/hr/permissions/:employeeId", authMiddleware, async (req, res) => {
  const employeeId = paramString(req.params.employeeId);
  try {
    const permissions = await db.prepare(`
      SELECT id, employee_id, can_access_inventory, can_access_delivery, can_access_reports, can_access_contracts, can_access_gps, can_access_nfc, updated_at FROM permissions WHERE employee_id = ?
    `).get(employeeId);
    res.json({ permissions: permissions || null });
  } catch (error) {
    console.error("[HR] Error fetching permissions:", error);
    res.json({ permissions: null });
  }
});

app.post("/api/hr/permissions", authMiddleware, async (req, res) => {
  const {
    employee_id,
    can_access_inventory,
    can_access_hr,
    can_access_delivery,
    can_access_contracts,
    can_access_transport_logistics,
    can_access_wedding_invitations,
    can_access_legal,
    can_access_ai,
    can_access_settings,
    is_admin,
  } = req.body;

  try {
    const id = randomUUID();
    await db.prepare(`
      INSERT INTO permissions (
        id, employee_id, can_access_inventory, can_access_hr, can_access_delivery,
        can_access_contracts, can_access_transport_logistics, can_access_wedding_invitations,
        can_access_legal, can_access_ai, can_access_settings, is_admin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      employee_id,
      can_access_inventory ?? false,
      can_access_hr ?? false,
      can_access_delivery ?? false,
      can_access_contracts ?? false,
      can_access_transport_logistics ?? false,
      can_access_wedding_invitations ?? false,
      can_access_legal ?? false,
      can_access_ai ?? false,
      can_access_settings ?? false,
      is_admin ?? false
    );
    res.json({ id });
  } catch (error) {
    console.error("[HR] Error creating permissions:", error);
    res.status(500).json({ error: "فشل إنشاء الصلاحيات" });
  }
});

app.patch("/api/hr/permissions/:employeeId", authMiddleware, async (req, res) => {
  const employeeId = paramString(req.params.employeeId);
  const {
    can_access_inventory,
    can_access_hr,
    can_access_delivery,
    can_access_contracts,
    can_access_transport_logistics,
    can_access_wedding_invitations,
    can_access_legal,
    can_access_ai,
    can_access_settings,
    is_admin,
  } = req.body;

  try {
    await db.prepare(`
      UPDATE permissions SET
        can_access_inventory = ?,
        can_access_hr = ?,
        can_access_delivery = ?,
        can_access_contracts = ?,
        can_access_transport_logistics = ?,
        can_access_wedding_invitations = ?,
        can_access_legal = ?,
        can_access_ai = ?,
        can_access_settings = ?,
        is_admin = ?,
        updated_at = NOW()
      WHERE employee_id = ?
    `).run(
      can_access_inventory ?? false,
      can_access_hr ?? false,
      can_access_delivery ?? false,
      can_access_contracts ?? false,
      can_access_transport_logistics ?? false,
      can_access_wedding_invitations ?? false,
      can_access_legal ?? false,
      can_access_ai ?? false,
      can_access_settings ?? false,
      is_admin ?? false,
      employeeId
    );
    res.json({ ok: true });
  } catch (error) {
    console.error("[HR] Error updating permissions:", error);
    res.status(500).json({ error: "فشل تحديث الصلاحيات" });
  }
});

app.post("/api/hr/employees/:id/parse-document", authMiddleware, uploadMemory.single("file"), async (req, res) => {
    const file = req.file;
    if (!file?.buffer?.length) {
      res.status(400).json({ error: "ملف مفقود" });
      return;
    }
    const name = (file.originalname || "").toLowerCase();
    const mime = file.mimetype || "";
    try {
      if (mime === "application/pdf" || name.endsWith(".pdf")) {
        const data = await pdfParse(file.buffer);
        res.json({ text: (data.text || "").trim() });
        return;
      }
      if (
        mime.includes("wordprocessingml") ||
        mime.includes("msword") ||
        name.endsWith(".docx") ||
        name.endsWith(".doc")
      ) {
        const r = await mammoth.extractRawText({ buffer: file.buffer });
        res.json({ text: (r.value || "").trim() });
        return;
      }
      res.status(415).json({ error: "نوع غير مدعوم. استعمل PDF أو Word." });
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : "فشل القراءة" });
    }
  }
);

app.patch("/api/hr/metrics/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const b = req.body as {
    week_label: string;
    production: number;
    logistics: number;
    quality: number;
  };
  const r = await db
    .prepare(
      `UPDATE production_metrics SET week_label = ?, production = ?, logistics = ?, quality = ? WHERE id = ? AND user_id = ?`
    )
    .run(b.week_label, b.production, b.logistics, b.quality, id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.get("/api/hr/metrics", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  let rows = await db
    .prepare("SELECT id, user_id, week_label, production, logistics, quality, created_at FROM production_metrics WHERE user_id = ? ORDER BY week_label")
    .all(userId) as Record<string, unknown>[];
  if (rows.length === 0) {
    const weeks = ["أسبوع 1", "أسبوع 2", "أسبوع 3", "أسبوع 4"];
    for (let i = 0; i < weeks.length; i++) {
      const id = randomUUID();
      await db.prepare(
        `INSERT INTO production_metrics (id, user_id, week_label, production, logistics, quality) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        userId,
        weeks[i],
        60 + i * 8 + Math.random() * 10,
        55 + i * 5,
        88 + Math.random() * 5
      );
    }
    rows = await db
      .prepare("SELECT id, user_id, week_label, production, logistics, quality, created_at FROM production_metrics WHERE user_id = ? ORDER BY week_label")
      .all(userId) as Record<string, unknown>[];
  }
  res.json({ metrics: rows });
});

async function getUserGateFlags(userId: string): Promise<{ bypass: boolean }> {
  const u = (await db
    .prepare("SELECT role, email, name FROM users WHERE id = ?")
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    .get(userId)) as { role: string; email: string; name: string } | undefined;
  if (!u) return { bypass: false };
  const bypass =
    u.role === "superadmin" ||
    u.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(u.email, u.name);
  return { bypass };
}

async function moduleAllowed(userId: string, mod: string): Promise<boolean> {
  if ((await getUserGateFlags(userId)).bypass) return true;
  /** رادار التأشيرة: مدمج في الخطة أو موافقة الأدمن (visa_unlock_approved) */
  if (mod === "visa") {
    const sub = (await db
      .prepare(
        `SELECT modules, ends_at, status FROM subscriptions WHERE user_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 1`
      )
      .get(userId)) as { modules: string; ends_at: string | null; status: string } | undefined;
    if (sub) {
      if (sub.ends_at) {
        const end = new Date(sub.ends_at).getTime();
        if (!Number.isFinite(end) || end <= Date.now()) {
          /* expired — fall through */
        } else {
          try {
            const mods = JSON.parse(sub.modules) as string[];
            if (Array.isArray(mods) && mods.includes("visa")) return true;
          } catch {
            /* ignore */
          }
        }
      } else {
        try {
          const mods = JSON.parse(sub.modules) as string[];
          if (Array.isArray(mods) && mods.includes("visa")) return true;
        } catch {
          /* ignore */
        }
      }
    }
    const u = (await db.prepare("SELECT visa_unlock_approved FROM users WHERE id = ?").get(userId)) as
      | { visa_unlock_approved: number }
      | undefined;
    return Boolean(u?.visa_unlock_approved);
  }
  if ((await userHasActiveTrial(userId)) && TRIAL_MODULE_IDS.has(mod)) return true;
  const sub = (await db
    .prepare(
      `SELECT modules, ends_at FROM subscriptions WHERE user_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 1`
    )
    .get(userId)) as { modules: string; ends_at: string | null } | undefined;
  if (!sub) return false;
  if (sub.ends_at) {
    const end = new Date(sub.ends_at).getTime();
    if (!Number.isFinite(end) || end <= Date.now()) return false;
  }
  try {
    const mods = JSON.parse(sub.modules) as string[];
    return Array.isArray(mods) && mods.includes(mod);
  } catch {
    return false;
  }
}

async function aiGenerateAllowed(userId: string, moduleName: string): Promise<boolean> {
  if ((await getUserGateFlags(userId)).bypass) return true;
  switch (moduleName) {
    case "legalAi":
      return (
        (await moduleAllowed(userId, "legal_ai")) ||
        (await moduleAllowed(userId, "law")) ||
        (await moduleAllowed(userId, "public"))
      );
    case "law":
      return await moduleAllowed(userId, "law");
    case "public":
      return await moduleAllowed(userId, "public");
    case "exam":
      return await moduleAllowed(userId, "edu");
    case "hrContract":
      return await moduleAllowed(userId, "hr");
    default:
      return false;
  }
}

app.get("/api/law/cases", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { limit = 50, offset = 0 } = req.query;
  if (!(await moduleAllowed(userId, "law"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = await db.prepare("SELECT id, user_id, title, client_name, deadline, status, created_at FROM lawyer_cases WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?").all(userId, Number(limit), Number(offset));
  res.json({ cases: rows });
});

app.post("/api/law/cases", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "law"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as { title: string; client_name: string; deadline?: string };
  const id = randomUUID();
  await db.prepare(
    `INSERT INTO lawyer_cases (id, user_id, title, client_name, deadline) VALUES (?, ?, ?, ?, ?)`
  ).run(id, userId, b.title, b.client_name, b.deadline ?? null);
  res.json({ id });
});

app.get("/api/acc/reports", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { limit = 50, offset = 0 } = req.query;
  if (!(await moduleAllowed(userId, "acc"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = await db.prepare("SELECT id, user_id, title, period, amount, notes, entry_type, created_at FROM accountant_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?").all(userId, Number(limit), Number(offset));
  res.json({ reports: rows });
});

app.post("/api/acc/reports", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "acc"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  try {
    const b = req.body as {
      title: string;
      period: string;
      amount?: number;
      notes?: string;
      entry_type?: string;
    };
    const id = randomUUID();
    const flow = b.entry_type === "income" ? "income" : "expense";
    await db.prepare(
      `INSERT INTO accountant_reports (id, user_id, title, period, amount, notes, entry_type) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, userId, b.title, b.period, b.amount ?? null, b.notes ?? null, flow);
    res.json({ id });
  } catch (error) {
    console.error("[Acc] Error creating report:", error);
    res.status(500).json({ error: "فشل إنشاء التقرير" });
  }
});

app.patch("/api/acc/reports/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  if (!(await moduleAllowed(userId, "acc"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as {
    title: string;
    period: string;
    amount?: number | null;
    notes?: string | null;
    entry_type?: string;
  };
  const flow = b.entry_type === "income" ? "income" : "expense";
  const r = await db
    .prepare(
      `UPDATE accountant_reports SET title = ?, period = ?, amount = ?, notes = ?, entry_type = ? WHERE id = ? AND user_id = ?`
    )
    .run(b.title, b.period, b.amount ?? null, b.notes ?? null, flow, id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.delete("/api/acc/reports/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const r = await db.prepare("DELETE FROM accountant_reports WHERE id = ? AND user_id = ?").run(id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.delete("/api/acc/reports/bulk-delete", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const b = req.body as { ids: string[] };
  if (!Array.isArray(b.ids) || b.ids.length === 0) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const placeholders = b.ids.map(() => "?").join(",");
  const r = await db.prepare(
    `DELETE FROM accountant_reports WHERE id IN (${placeholders}) AND user_id = ?`
  ).run(...b.ids, userId);
  res.json({ ok: true, deleted: r.changes });
});

app.get("/api/reminders", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const rows = await db.prepare("SELECT id, user_id, channel, target, message, due_at, sent, created_at FROM reminders WHERE user_id = ?").all(userId);
  res.json({ reminders: rows });
});

app.post("/api/reminders", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const b = req.body as {
    channel: string;
    target: string;
    message: string;
    due_at: string;
  };
  const id = randomUUID();
  await db.prepare(
    `INSERT INTO reminders (id, user_id, channel, target, message, due_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, userId, b.channel, b.target, b.message, b.due_at);
  res.json({ id, note: "في الإنتاج: ربط Twilio / SendGrid / WhatsApp Business API" });
});

app.delete("/api/reminders/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const r = await db.prepare("DELETE FROM reminders WHERE id = ? AND user_id = ?").run(id, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.delete("/api/reminders/bulk-delete", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const b = req.body as { ids: string[] };
  if (!Array.isArray(b.ids) || b.ids.length === 0) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const placeholders = b.ids.map(() => "?").join(",");
  const r = await db.prepare(
    `DELETE FROM reminders WHERE id IN (${placeholders}) AND user_id = ?`
  ).run(...b.ids, userId);
  res.json({ ok: true, deleted: r.changes });
});

function mockAiText(
  module: string,
  locale: string,
  ctx: Record<string, string>
): string {
  const name = ctx.name || "—";
  const city = ctx.city || "—";
  const amount = ctx.amount || "";
  if (module === "public") {
    if (locale.startsWith("ar"))
      return `مسودة آلية: يُذكر الطرف ${name}، بمدينة ${city}${amount ? `، عن مبلغ ${amount} درهم` : ""}. يُراجع النص من طرف الكاتب العمومي قبل التوقيع.`;
    if (locale.startsWith("fr"))
      return `Ébauche auto : partie ${name}, ${city}${amount ? `, montant ${amount} MAD` : ""}. Révision par l’officier requise.`;
    if (locale === "es")
      return `Borrador automático: parte ${name}, ${city}${amount ? `, importe ${amount} MAD` : ""}. Revisión del fedatario obligatoria.`;
    return `Auto-draft: party ${name}, ${city}${amount ? `, amount ${amount} MAD` : ""}. Notarial review required.`;
  }
  if (module === "exam") {
    const subj = ctx.subject || name || "المادة";
    const lvl = ctx.level || "";
    const line = locale.startsWith("ar")
      ? `أسئلة مقترحة (إرشادية) في «${subj}»${lvl ? ` — المستوى: ${lvl}` : ""} — وفق إطار 51.17؛ راجع المنسق البيداغوجي.`
      : locale.startsWith("fr")
        ? `Questions indicatives — « ${subj} »${lvl ? `, niveau : ${lvl}` : ""} — cadre 51.17 ; relecture pédagogique requise.`
        : `Sample assessment items for "${subj}"${lvl ? ` (level: ${lvl})` : ""} — align to Morocco framework; pedagogical review required.`;
    return `${line}\n1) … (5 نقط)\n2) … (5 نقط)\n3) … (10 نقط)\n4) … (10 نقط)`;
  }
  if (module === "legalAi") {
    const who = ctx.fullName || name;
    const subj = ctx.requestType || ctx.requestTypeLabel || "";
    if (locale.startsWith("ar"))
      return `مسودة إرشادية (المملكة المغربية): الموضوع: ${subj || "طلب إداري"}. يُذكر صاحب الطلب ${who}${ctx.address ? `، العنوان: ${ctx.address}` : ""}. يُستند إلى التشريع المغربي الجاري به العمل؛ يُراجع النص قبل الإيداع.`;
    if (locale.startsWith("fr"))
      return `Ébauche indicative (Royaume du Maroc) : objet ${subj || "demande administrative"}, partie ${who}. Droit marocain en vigueur ; révision avant dépôt.`;
    if (locale === "es")
      return `Borrador orientativo (Reino de Marruecos): asunto ${subj || "solicitud"}, parte ${who}. Legislación marroquí aplicable; revisión antes del depósito.`;
    return `Indicative draft (Kingdom of Morocco): matter ${subj || "administrative request"}, party ${who}. Grounded in applicable Moroccan law; review before filing.`;
  }
  if (module === "hrContract") {
    const emp = ctx.employee || ctx.name || "—";
    if (ctx.docKind === "dismissal_grounds") {
      const hint = (ctx.groundsHint || "").trim() || "—";
      if (locale.startsWith("ar"))
        return `مسودة أسس فصل إرشادية (المغرب): توسيع الملاحظات الموجزة أدناه إلى صياغة رسمية محايدة تتوافق مع أحكام مدونة الشغل؛ دون إحداث وقائع غير مذكورة. ملاحظات: ${hint}. يُراجع من المحامي.`;
      if (locale.startsWith("fr"))
        return `Motifs de licenciement (Maroc) : à partir de ces notes factuelles, rédiger un texte formel et sobre, cadre Code du travail ; n’inventez pas de faits. Notes : ${hint}. Révision juridique requise.`;
      return `Morocco dismissal grounds draft: expand factual notes into formal, code-grounded language; do not invent facts. Notes: ${hint}. Legal review required.`;
    }
    if (ctx.docKind === "internal_rules_polish") {
      const raw = (ctx.rulesExcerpt || "").trim().slice(0, 2000) || "—";
      if (locale.startsWith("ar"))
        return `العناية بالنص الداخلي للمؤسسة: حوّل النقاط أدناه إلى فق رات لائحة داخلية بلغة إدارية عربية فصحى مناسبة للشركات في المغرب، دون مخالفة ظاهرة لمدونة الشغل. المصدر: ${raw}`;
      if (locale.startsWith("fr"))
        return `Règlement intérieur (Maroc) : reformuler le texte brut en articles/clauses lisibles, ton professionnel, droit marocain du travail en tête. Texte : ${raw}`;
      return `Internal work rules (Morocco): rewrite the following bullet/notes into clear policy clauses; professional tone. Source: ${raw}`;
    }
    if (locale.startsWith("ar"))
      return `مسودة عقد عمل (مغرب): بين ${ctx.employer || "المشغّل"} والموظف ${emp} — المسمى ${ctx.jobTitle || "—"}، الأجر ${ctx.salaryGross || "—"} درهم، نوع ${ctx.contractType || "CDI"}. يُراجع لدى المحامي قبل التوقيع.`;
    if (locale.startsWith("fr"))
      return `Projet de contrat de travail (Maroc) : ${ctx.employer || "Employeur"} / ${emp}, poste ${ctx.jobTitle || "—"}, salaire ${ctx.salaryGross || "—"} MAD, ${ctx.contractType || "CDI"}. Révision juridique requise.`;
    return `Employment contract draft (Morocco): ${ctx.employer || "Employer"} / ${emp}, role ${ctx.jobTitle || "—"}, salary ${ctx.salaryGross || "—"} MAD, ${ctx.contractType || "CDI"}. Legal review required.`;
  }
  if (module === "mediaLab") {
    const topic = ctx.prompt || ctx.topic || name;
    if (locale.startsWith("ar"))
      return `مقترح إشهاري لـ «${topic}»: عنوان قصير جذّاب، ألوان زاهية (أزرق ملكي + برتقالي ذهبي)، دعوة واضحة للاتصال، ومشهد فيديو مدته حتى 60 ثانية: لقطات منتج/خدمة + شعار في الختام.`;
    if (locale.startsWith("fr"))
      return `Proposition promo « ${topic} » : accroche courte, couleurs vives (bleu royal + orange), appel à l’action, storyboard vidéo ≤ 60 s : plans produit/service + logo final.`;
    if (locale === "es")
      return `Propuesta promocional «${topic}»: titular breve, colores vivos (azul real + naranja), llamada a la acción, guion de vídeo ≤ 60 s: planos + logo final.`;
    return `Promo brief for "${topic}": short headline, bold colors (royal blue + orange), clear CTA, ≤60s video storyboard: product shots + closing logo.`;
  }
  return `Context: ${name}, ${city}. (Smart Al-Idara Pro — AI assist)`;
}

function buildAiPrompt(module: string, locale: string, ctx: Record<string, string>): string {
  const json = JSON.stringify(ctx);
  const moroccanLaw =
    "Ground the draft in Moroccan law in force: Constitution (2011). Cite and apply as relevant: Dahir 1-58-250 (Code of Civil Procedure) for civil matters; Moroccan criminal procedure codes for penal matters; Law 03-12 (administrative justice); specialized codes and dahirs. Ensure wording supports formal admissibility (form and substance) before Moroccan courts and administrations.";
  const labourMorocco =
    "Ground the text in the Moroccan Labour Code (Book One of Dahir 1-03-19 as amended), CNSS/AMO rules where relevant, legal working hours, trial periods, and applicable collective agreements. Do not fabricate facts. Recommend legal review before signature.";
  const educationMorocco =
    "Align with Morocco Framework Law 51.17 on education and training and official competency frameworks where relevant. Use clear formal language suitable for classroom assessment; include numbered questions and suggested marks when appropriate. No markdown.";
  const base = `You are a legal and administrative drafting assistant for the Kingdom of Morocco (Smart Al-Idara Pro). Module: ${module}. Locale: ${locale}. User data (JSON): ${json}. Produce concise formal text in the user's language only, no markdown, max 400 words.`;

  if (module === "law" || module === "public" || module === "legalAi") {
    return `${base} ${moroccanLaw} If existingDraft or userNotes is present, refine and complete the request body for filing — preserve factual data; do not duplicate the formal recipient line unnecessarily; use structured paragraphs.`;
  }
  if (module === "exam") {
    return `You are an expert Moroccan teacher / pedagogy assessor. Locale: ${locale}. User data (JSON): ${json}. ${educationMorocco} Output numbered exam questions (plain text only). If subject or level is provided, match difficulty. Prefer 4–8 items unless context asks otherwise. Max 650 words.`;
  }
  if (module === "hrContract") {
    if (ctx.docKind === "dismissal_grounds") {
      return `You are an HR and labour-law writing assistant (Morocco). Locale: ${locale}. JSON: ${json}. Expand groundsHint into formal termination grounds: neutral, factual tone; categories under the Labour Code (serious misconduct, economic, etc.) only as hypotheses if they fit the notes — never invent incidents. Max 320 words. Plain text.`;
    }
    if (ctx.docKind === "internal_rules_polish") {
      return `You are drafting internal company policy prose for Morocco. Locale: ${locale}. JSON: ${json}. Rewrite rulesExcerpt into coherent numbered articles suitable for internal handbook; professional tone; respect Labour Code minima. Max 500 words. Plain text.`;
    }
    return `${base} ${labourMorocco} Deliver a single complete employment contract body with numbered articles where helpful.`;
  }
  if (module === "mediaLab") {
    const fmt = ctx.format;
    if (fmt === "logo_brief_vector") {
      return `You are a principal brand designer. Locale: ${locale}. JSON context: ${json}. Deliver a professional logo system brief: naming idea, symbolic meaning, primary palette (hex), typography pairing, geometric construction, clear-space rules, misuse warnings, and three lockup descriptions (wordmark, emblem, stacked). Plain text only, no markdown, max 220 words.`;
    }
    return `You are a senior creative director for premium cinematic ads. Locale: ${locale}. JSON context: ${json}. Produce high-fidelity, broadcast-ready ideas. Plain text only, no markdown, max 220 words. Output: (1) headline; (2) two punchy taglines; (3) five cinematic shots with lighting and lens notes (≤60s total). If format is ad_script_60s, add a full second-by-second script-to-video outline: VO line + on-screen visual + transition for each second 1–60.`;
  }
  return base;
}

/** تخزين مؤقت قصير لردود mediaLab فقط — يقلل زمن التكرار دون تخزين بيانات قانونية حساسة */
const mediaLabAiCache = new Map<string, { text: string; exp: number }>();
const MEDIA_AI_CACHE_MS = 90_000;

function stableContextKey(ctx: Record<string, string>): string {
  const keys = Object.keys(ctx).sort();
  return keys.map((k) => `${k}:${ctx[k] ?? ""}`).join("|");
}

app.post("/api/ai/generate", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { module, locale, context } = req.body as {
    module?: string;
    locale?: string;
    context?: Record<string, string>;
  };
  if (!module || !context || typeof context !== "object") {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  if (!(await aiGenerateAllowed(userId, module))) {
    res.status(403).json({ error: "القسم غير مفعّل أو انتهى الاشتراك" });
    return;
  }
  const loc = locale ?? "ar-MA";
  const mediaKey = module === "mediaLab" ? `${loc}:${stableContextKey(context)}` : "";
  if (module === "mediaLab" && mediaKey) {
    const hit = mediaLabAiCache.get(mediaKey);
    if (hit && hit.exp > Date.now()) {
      res.json({ text: hit.text });
      return;
    }
  }
  const maxTokens =
    module === "mediaLab" ? 420 : module === "exam" || module === "hrContract" ? 1400 : module === "legalAi" ? 1200 : 900;
  const key = process.env.OPENAI_API_KEY;
  if (key) {
    try {
      const prompt = buildAiPrompt(module, loc, context);
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: prompt }],
          max_tokens: maxTokens,
          temperature: module === "mediaLab" ? 0.65 : 0.7,
        }),
      });
      const json = (await r.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = json?.choices?.[0]?.message?.content?.trim();
      if (text) {
        if (module === "mediaLab" && mediaKey) {
          mediaLabAiCache.set(mediaKey, { text, exp: Date.now() + MEDIA_AI_CACHE_MS });
          if (mediaLabAiCache.size > 80) {
            const now = Date.now();
            for (const [k, v] of mediaLabAiCache) {
              if (v.exp <= now) mediaLabAiCache.delete(k);
            }
          }
        }
        res.json({ text });
        return;
      }
    } catch {
      /* fallback mock */
    }
  }
  const fallback = mockAiText(module, loc, context);
  if (module === "mediaLab" && mediaKey) {
    mediaLabAiCache.set(mediaKey, { text: fallback, exp: Date.now() + MEDIA_AI_CACHE_MS });
  }
  res.json({ text: fallback });
});

app.get("/api/studio/capabilities", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const allowed = await aiGenerateAllowed(userId, "mediaLab");
  const user = await db.prepare("SELECT ai_api_key FROM users WHERE id = ?").get(userId) as
    | { ai_api_key: string | null }
    | undefined;
  const openAiKeyConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
  const geminiKeyConfigured = Boolean(
    resolveGeminiImageApiKey(user?.ai_api_key, process.env.GEMINI_API_KEY)
  );
  const textToImage = Boolean(allowed && (openAiKeyConfigured || geminiKeyConfigured));
  res.json({ textToImage, openAiKeyConfigured, geminiKeyConfigured });
});

app.post("/api/studio/text-to-image", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await aiGenerateAllowed(userId, "mediaLab"))) {
    res.status(403).json({ error: "القسم غير مفعّل أو انتهى الاشتراك" });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({ error: "توليد الصور غير مفعّل على الخادم" });
    return;
  }
  const body = req.body as { prompt?: string; size?: string };
  const prompt = (body.prompt ?? "").trim().slice(0, 4000);
  if (!prompt.length) {
    res.status(400).json({ error: "الوصف ناقص" });
    return;
  }
  const sizeRaw = body.size ?? "1024x1024";
  const size =
    sizeRaw === "1792x1024" || sizeRaw === "1024x1792" || sizeRaw === "1024x1024"
      ? sizeRaw
      : "1024x1024";
  try {
    const r = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "dall-e-3",
        prompt,
        n: 1,
        size,
        quality: "hd",
        response_format: "b64_json",
      }),
    });
    const json = (await r.json()) as {
      data?: { b64_json?: string }[];
      error?: { message?: string };
    };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) {
      const msg = json.error?.message ?? `openai_images_${r.status}`;
      res.status(r.ok ? 502 : r.status).json({ error: msg });
      return;
    }
    res.json({ b64 });
  } catch {
    res.status(500).json({ error: "فشل الاتصال بتوليد الصورة" });
  }
});


/** Google Gemini AI - Document Summarization */
app.post("/api/ai/summarize", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { content, locale } = req.body as { content?: string; locale?: string };

  if (!content || typeof content !== "string" || content.trim().length === 0) {
    res.status(400).json({ error: "محتوى الوثيقة ناقص" });
    return;
  }

  // Check if user has valid subscription (not just "ai" module)
  const user = await db.prepare("SELECT role, email, name FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }
  
  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);
  
  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل. يرجى تفعيل اشتراكك للوصول إلى المساعد الذكي." });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك. يرجى تجديد اشتراكك للوصول إلى المساعد الذكي." });
        return;
      }
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({ error: "خدمة الذكاء الاصطناعي غير مفعّلة" });
    return;
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });

    const currentDate = new Date();
    const dateStr = currentDate.toLocaleDateString('ar-MA', { 
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });

    const systemPrompt = locale === "ar-MA" || locale === "ar"
      ? `[معلومات النظام الهامة: التاريخ الحالي اليوم هو ${dateStr} ونحن الآن في سنة 2026 ميلادية. أجب دائماً بناءً على هذا التاريخ الحالي بدقة وموثوقية وتجنب تماماً الإشارة إلى سنة 2024].
         
         لخص الوثيقة التالية إلى نقاط واضحة ومهنية. ركز على المعلومات الأساسية والأرقام والتواريخ المهمة.
         استخدم الدارجة المغربية أو العربية الفصحى. اجعل التلخيص سهل القراءة والفهم.`
      : `[Important System Information: Today's date is ${currentDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} and we are now in the year 2026. Always answer based on this current date accurately and reliably, avoid any reference to the year 2024].
         
         Summarize the following document into clear, professional bullet points. Focus on key information, numbers, and important dates.
         Make the summary easy to read and understand.`;

    const fullPrompt = `${systemPrompt}\n\nمحتوى الوثيقة:\n${content}`;
    const result = await model.generateContent(fullPrompt);

    const response = result.response;
    const text = response.text();

    res.json({ summary: text });
  } catch (error: any) {
    console.error("Gemini summarize error:", error);
    const errorMessage = error?.message || String(error);
    console.error("Error details:", errorMessage);
    
    res.status(500).json({ 
      error: (locale?.startsWith("ar") ?? false) 
        ? "فشل في تلخيص الوثيقة. الخدمة قد تكون مشغولة حالياً. يرجى المحاولة مرة أخرى لاحقاً."
        : "Failed to summarize document. The service may be busy. Please try again later.",
      details: errorMessage
    });
  }
});

/** Google Gemini AI - OCR for ID Cards and Documents */
app.post("/api/ai/ocr", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { imageData, locale, documentType } = req.body as {
    imageData?: string;
    locale?: string;
    documentType?: "id_card" | "document" | "general";
  };

  if (!imageData || typeof imageData !== "string") {
    res.status(400).json({ error: "بيانات الصورة ناقصة" });
    return;
  }

  // Check if user has valid subscription (not just "ai" module)
  const user = await db.prepare("SELECT role, email, name FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }
  
  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);
  
  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل. يرجى تفعيل اشتراكك للوصول إلى المساعد الذكي." });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك. يرجى تجديد اشتراكك للوصول إلى المساعد الذكي." });
        return;
      }
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({ error: "خدمة الذكاء الاصطناعي غير مفعّلة" });
    return;
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });

    const currentDate = new Date();
    const dateStr = currentDate.toLocaleDateString('ar-MA', { 
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });

    const dateContext = locale === "ar-MA" || locale === "ar"
      ? `[معلومات النظام الهامة: التاريخ الحالي اليوم هو ${dateStr} ونحن الآن في سنة 2026 ميلادية. أجب دائماً بناءً على هذا التاريخ الحالي بدقة وموثوقية وتجنب تماماً الإشارة إلى سنة 2024].`
      : `[Important System Information: Today's date is ${currentDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} and we are now in the year 2026. Always answer based on this current date accurately and reliably, avoid any reference to the year 2024].`;

    let systemPrompt = "";
    if (documentType === "id_card") {
      systemPrompt = locale === "ar-MA" || locale === "ar"
        ? `${dateContext}
           
           أنت خبير في قراءة البطاقات الوطنية المغربية. استخرج المعلومات بدقة عالية من الصورة.
           يجب أن تُرجع JSON فقط بالتنسيق التالي:
           {
             "firstName": "الاسم الشخصي",
             "lastName": "اسم العائلة",
             "nationalId": "رقم البطاقة الوطنية",
             "dateOfBirth": "تاريخ الميلاد (YYYY-MM-DD)",
             "placeOfBirth": "مكان الولادة",
             "address": "العنوان الكامل",
             "gender": "الجنس (ذكر/أنثى)"
           }
           تأكد من عدم وجود أخطاء إملائية. استخرج النص بالعربية والفرنسية كما هو مكتوب.`
        : `${dateContext}
           
           You are an expert in reading Moroccan national ID cards. Extract information with high accuracy from the image.
           Return ONLY JSON in the following format:
           {
             "firstName": "First name",
             "lastName": "Last name",
             "nationalId": "National ID number",
             "dateOfBirth": "Date of birth (YYYY-MM-DD)",
             "placeOfBirth": "Place of birth",
             "address": "Full address",
             "gender": "Gender (male/female)"
           }
           Ensure no typos. Extract text in Arabic and French as written.`;
    } else {
      systemPrompt = locale === "ar-MA" || locale === "ar"
        ? `استخرج جميع النصوص من الصورة بدقة عالية. يدعم العربية والفرنسية والإنجليزية والإسبانية.
           ركز على الأرقام والتواريخ والأسماء والعناوين. أرجع النص المستخرج فقط.`
        : `Extract all text from the image with high accuracy. Supports Arabic, French, English, and Spanish.
           Focus on numbers, dates, names, and addresses. Return only the extracted text.`;
    }

    const imagePart = {
      inlineData: {
        data: imageData.split(",")[1],
        mimeType: "image/jpeg",
      },
    };

    const result = await model.generateContent([systemPrompt, imagePart]);

    const response = result.response;
    const text = response.text();

    if (documentType === "id_card") {
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const jsonData = JSON.parse(jsonMatch[0]);
          res.json({ extracted: jsonData });
        } else {
          res.json({ extracted: { rawText: text } });
        }
      } catch {
        res.json({ extracted: { rawText: text } });
      }
    } else {
      res.json({ extracted: { text } });
    }
  } catch (error: any) {
    console.error("Gemini OCR error:", error);
    const errorMessage = error?.message || String(error);
    console.error("Error details:", errorMessage);
    
    res.status(500).json({ 
      error: (locale?.startsWith("ar") ?? false) 
        ? "فشل في معالجة الصورة. الخدمة قد تكون مشغولة حالياً. يرجى المحاولة مرة أخرى لاحقاً."
        : "Failed to process image. The service may be busy. Please try again later.",
      details: errorMessage
    });
  }
});

/** Google Gemini AI - Image Generation (using Imagen) */
app.post("/api/ai/image", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { prompt } = req.body as { prompt?: string };
  
  // Support header-based API keys (from the new hybrid system)
  const headerOpenAIKey = req.headers['x-openai-api-key'] as string;
  const headerGeminiKey = req.headers['x-gemini-api-key'] as string;

  if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
    res.status(400).json({ error: "الوصف ناقص" });
    return;
  }

  // Check if user has valid subscription (not just "ai" module)
  const user = await db.prepare("SELECT role, email, name, ai_api_key, ai_provider FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string; ai_api_key: string | null; ai_provider: string | null }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }
  
  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);
  
  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل. يرجى تفعيل اشتراكك للوصول إلى المساعد الذكي." });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك. يرجى تجديد اشتراكك للوصول إلى المساعد الذكي." });
        return;
      }
    }
  }

  // Priority: Use Pollinations.ai as default (free, no API key required)
  // Only use paid APIs if user explicitly provides valid keys
  let finalProvider = 'pollinations';
  let apiKey = null;
  
  // Check for user-provided API keys (from headers first, then from database)
  if (headerOpenAIKey && headerOpenAIKey.trim().length > 15) {
    finalProvider = 'openai';
    apiKey = headerOpenAIKey.trim();
  } else if (headerGeminiKey && headerGeminiKey.trim().length > 15) {
    finalProvider = 'gemini';
    apiKey = headerGeminiKey.trim();
  } else if (user.ai_api_key && user.ai_api_key.trim().length > 15) {
    apiKey = user.ai_api_key.trim();
    // Auto-detect provider from key
    if (user.ai_provider) {
      finalProvider = user.ai_provider;
    } else {
      if (apiKey.startsWith('sk-')) finalProvider = 'openai';
      else if (apiKey.startsWith('AIza')) finalProvider = 'gemini';
      else if (apiKey.startsWith('gsk_')) finalProvider = 'groq';
      else if (apiKey.startsWith('hf_')) finalProvider = 'huggingface';
      else if (apiKey.startsWith('key_')) finalProvider = 'together';
    }
    console.log('Using API key from database for user:', userId, 'Provider:', finalProvider);
  } else if (process.env.GEMINI_API_KEY?.trim()) {
    finalProvider = 'gemini';
    apiKey = process.env.GEMINI_API_KEY.trim();
    console.log('Using GEMINI_API_KEY from environment as fallback');
  } else if (process.env.OPENAI_API_KEY?.trim()) {
    finalProvider = 'openai';
    apiKey = process.env.OPENAI_API_KEY.trim();
    console.log('Using OPENAI_API_KEY from environment as fallback');
  }
  
  // Always try Pollinations.ai first (free, reliable)
  try {
    // Translate Arabic to English for better image generation
    let englishPrompt = prompt;
    console.log('Pollinations AI - Generating image for prompt:', prompt.substring(0, 50) + '...');
    
    try {
      const translationRes = await fetch(`https://text.pollinations.ai/${encodeURIComponent('Translate this Arabic text to English for image generation. Return ONLY the English translation: ' + prompt)}`);
      const translatedText = await translationRes.text();
      if (translatedText && translatedText.trim()) {
        englishPrompt = translatedText.trim();
        console.log('Pollinations AI - Translated prompt:', englishPrompt.substring(0, 50) + '...');
      }
    } catch (e) {
      console.log("Pollinations AI - Translation failed, using original prompt");
    }

    const encodedPrompt = encodeURIComponent(englishPrompt);
    const imageUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=1024&seed=${Math.floor(Math.random() * 1000000)}&nologo=true`;
    
    console.log('Pollinations AI - Fetching image from:', imageUrl);
    
    // Fetch image as arraybuffer
    const imageResponse = await fetch(imageUrl, {
      headers: {
        'Accept': 'image/*',
      }
    });
    
    console.log('Pollinations AI - Response status:', imageResponse.status);
    console.log('Pollinations AI - Content-Type:', imageResponse.headers.get('content-type'));
    
    if (!imageResponse.ok) {
      const errorText = await imageResponse.text();
      console.log('Pollinations AI - Error response:', errorText.substring(0, 200));
      throw new Error(`Pollinations returned status ${imageResponse.status}`);
    }
    
    const buffer = await imageResponse.arrayBuffer();
    
    if (buffer.byteLength === 0) {
      throw new Error('Empty image buffer from Pollinations');
    }
    
    console.log('Pollinations AI - Buffer size:', buffer.byteLength);
    
    // Check content type to ensure it's an image
    const contentType = imageResponse.headers.get('content-type');
    if (contentType && !contentType.startsWith('image/')) {
      console.log('Pollinations returned non-image content:', contentType);
      // Try to convert anyway if it's not HTML error page
      if (contentType.includes('text/html')) {
        throw new Error('Pollinations returned HTML error page instead of image');
      }
    }
    
    // Use sharp to optimize and convert to base64 with better error handling
    try {
      const sharp = (await import('sharp')).default;
      const optimizedBuffer = await sharp(Buffer.from(buffer))
        .toFormat('jpeg', { quality: 85 })
        .toBuffer();
      
      const base64 = optimizedBuffer.toString('base64');
      
      console.log('Pollinations AI - Successfully generated image');
      res.json({ b64: base64, imageUrl: `data:image/jpeg;base64,${base64}`, provider: 'Pollinations AI (Free)' });
      return;
    } catch (sharpError) {
      console.error('Sharp processing error:', sharpError);
      // Fallback: convert buffer directly to base64 without sharp optimization
      const base64 = Buffer.from(buffer).toString('base64');
      console.log('Pollinations AI - Using raw buffer conversion');
      res.json({ b64: base64, imageUrl: `data:image/jpeg;base64,${base64}`, provider: 'Pollinations AI (Raw)' });
      return;
    }
  } catch (pollinationsError) {
    console.error('Pollinations.ai image generation error:', pollinationsError);
    
    // If Pollinations fails and we have a paid API key, try that as fallback
    if (finalProvider !== 'pollinations' && apiKey) {
      // For OpenAI provider (header or DB key)
      if (finalProvider === 'openai') {
        const openaiKey = headerOpenAIKey || user.ai_api_key?.trim() || process.env.OPENAI_API_KEY?.trim();
        if (!openaiKey) {
          res.status(503).json({ error: "خدمة الذكاء الاصطناعي غير مفعّلة. يرجى إضافة مفتاح API في الإعدادات." });
          return;
        }
        
        try {
          const response = await fetch('https://api.openai.com/v1/images/generations', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${openaiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'dall-e-3',
              prompt: prompt,
              n: 1,
              size: '1024x1024',
              response_format: 'b64_json',
            }),
          });

          if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error?.message || 'OpenAI API error');
          }

          const data = await response.json();
          const b64 = data.data[0]?.b64_json;
          if (b64) {
            res.json({ b64, provider: 'OpenAI DALL-E 3' });
            return;
          } else {
            throw new Error('No image data returned');
          }
        } catch (error) {
          console.error('OpenAI image generation error:', error);
          // Fallback to pollinations.ai
          try {
            let englishPrompt = prompt;
            try {
              const translationRes = await fetch(`https://text.pollinations.ai/${encodeURIComponent('Translate this Arabic text to English for image generation. Return ONLY the English translation: ' + prompt)}`);
              const translatedText = await translationRes.text();
              if (translatedText && translatedText.trim()) {
                englishPrompt = translatedText.trim();
              }
            } catch (e) {
              console.log("Translation failed, using original prompt");
            }

            const encodedPrompt = encodeURIComponent(englishPrompt);
            const imageUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=1024&seed=${Math.floor(Math.random() * 1000000)}&nologo=true`;
            
            const imageResponse = await fetch(imageUrl);
            
            if (!imageResponse.ok) {
              throw new Error(`Pollinations returned status ${imageResponse.status}`);
            }
            
            const buffer = await imageResponse.arrayBuffer();
            
            if (buffer.byteLength === 0) {
              throw new Error('Empty image buffer from Pollinations');
            }
            
            const sharp = (await import('sharp')).default;
            const optimizedBuffer = await sharp(Buffer.from(buffer))
              .toFormat('jpeg', { quality: 85 })
              .toBuffer();
            
            const base64 = optimizedBuffer.toString('base64');
            res.json({ b64: base64, imageUrl: `data:image/jpeg;base64,${base64}`, provider: 'Pollinations AI (OpenAI Fallback)' });
            return;
          } catch (fallbackError) {
            console.error('Pollinations fallback error:', fallbackError);
            res.status(500).json({ error: 'فشل الاتصال بـ OpenAI والبديل المجاني' });
            return;
          }
        }
      }
      
      // For Gemini provider
      if (finalProvider === 'gemini') {
        try {
          const { generateGeminiImageViaRest, extractGeminiInlineImageData } = await import('./aiImageGeneration');
          const models = ['imagen-3.0-generate-001', 'imagen-3.0-generate-001:generate-image', 'gemini-2.0-flash-exp'];
          
          for (const model of models) {
            try {
              const result = await generateGeminiImageViaRest(apiKey, model, prompt);
              const b64 = extractGeminiInlineImageData(result);
              if (b64) {
                res.json({ b64, provider: `Gemini ${model}` });
                return;
              }
            } catch (modelError) {
              console.log(`Gemini model ${model} failed:`, modelError);
              continue;
            }
          }
          
          // All Gemini models failed, fallback to Pollinations
          throw new Error('All Gemini models failed');
        } catch (error) {
          console.error('Gemini image generation error:', error);
          // Fallback to pollinations.ai
          try {
            let englishPrompt = prompt;
            try {
              const translationRes = await fetch(`https://text.pollinations.ai/${encodeURIComponent('Translate this Arabic text to English for image generation. Return ONLY the English translation: ' + prompt)}`);
              const translatedText = await translationRes.text();
              if (translatedText && translatedText.trim()) {
                englishPrompt = translatedText.trim();
              }
            } catch (e) {
              console.log("Translation failed, using original prompt");
            }

            const encodedPrompt = encodeURIComponent(englishPrompt);
            const imageUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=1024&seed=${Math.floor(Math.random() * 1000000)}&nologo=true`;
            
            const imageResponse = await fetch(imageUrl);
            
            if (!imageResponse.ok) {
              throw new Error(`Pollinations returned status ${imageResponse.status}`);
            }
            
            const buffer = await imageResponse.arrayBuffer();
            
            if (buffer.byteLength === 0) {
              throw new Error('Empty image buffer from Pollinations');
            }
            
            const sharp = (await import('sharp')).default;
            const optimizedBuffer = await sharp(Buffer.from(buffer))
              .toFormat('jpeg', { quality: 85 })
              .toBuffer();
            
            const base64 = optimizedBuffer.toString('base64');
            res.json({ b64: base64, imageUrl: `data:image/jpeg;base64,${base64}`, provider: 'Pollinations AI (Gemini Fallback)' });
            return;
          } catch (fallbackError) {
            console.error('Pollinations fallback error:', fallbackError);
            res.status(500).json({ error: 'فشل الاتصال بـ Gemini والبديل المجاني' });
            return;
          }
        }
      }
      
      // For Together AI provider
      if (finalProvider === 'together') {
        try {
          console.log('Together AI Image - Attempting connection with key:', apiKey.substring(0, 10) + '...');
          
          // Translate Arabic to English for better image generation
          let englishPrompt = prompt;
          try {
            const translationRes = await fetch(`https://text.pollinations.ai/${encodeURIComponent('Translate this Arabic text to English for image generation. Return ONLY the English translation: ' + prompt)}`);
            const translatedText = await translationRes.text();
            if (translatedText && translatedText.trim()) {
              englishPrompt = translatedText.trim();
            }
          } catch (e) {
            console.log("Translation failed, using original prompt");
          }

          console.log('Together AI Image - Sending request with prompt:', englishPrompt.substring(0, 100) + '...');
          
          const response = await fetch('https://api.together.xyz/v1/images/generations', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'black-forest-labs/FLUX.1-schnell',
              prompt: englishPrompt,
              width: 1024,
              height: 1024,
              steps: 4,
              n: 1,
              response_format: 'b64_json',
            }),
          });

          console.log('Together AI Image - Response status:', response.status);
          
          if (!response.ok) {
            const errorText = await response.text();
            console.log('Together AI Image - Error response:', errorText);
            
            try {
              const error = JSON.parse(errorText);
              const errorMsg = error.error?.message || error.message || 'Together AI API error';
              console.log('Together AI Image - Parsed error:', errorMsg);
              throw new Error(errorMsg);
            } catch (parseError) {
              console.log('Together AI Image - Parse error:', parseError);
              throw new Error('فشل الاتصال بخادم Together AI - ' + errorText.substring(0, 200));
            }
          }

          const data = await response.json();
          const b64 = data.data?.[0]?.b64_json;
          if (b64) {
            res.json({ b64, provider: 'Together AI FLUX.1' });
            return;
          } else {
            throw new Error('No image data returned from Together AI');
          }
        } catch (error) {
          console.error('Together AI image generation error:', error);
          // Fallback to pollinations.ai
          try {
            let englishPrompt = prompt;
            try {
              const translationRes = await fetch(`https://text.pollinations.ai/${encodeURIComponent('Translate this Arabic text to English for image generation. Return ONLY the English translation: ' + prompt)}`);
              const translatedText = await translationRes.text();
              if (translatedText && translatedText.trim()) {
                englishPrompt = translatedText.trim();
              }
            } catch (e) {
              console.log("Translation failed, using original prompt");
            }

            const encodedPrompt = encodeURIComponent(englishPrompt);
            const imageUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=1024&seed=${Math.floor(Math.random() * 1000000)}&nologo=true`;
            
            const imageResponse = await fetch(imageUrl);
            
            if (!imageResponse.ok) {
              throw new Error(`Pollinations returned status ${imageResponse.status}`);
            }
            
            const buffer = await imageResponse.arrayBuffer();
            
            if (buffer.byteLength === 0) {
              throw new Error('Empty image buffer from Pollinations');
            }
            
            const sharp = (await import('sharp')).default;
            const optimizedBuffer = await sharp(Buffer.from(buffer))
              .toFormat('jpeg', { quality: 85 })
              .toBuffer();
            
            const base64 = optimizedBuffer.toString('base64');
            res.json({ b64: base64, imageUrl: `data:image/jpeg;base64,${base64}`, provider: 'Pollinations AI (Together AI Fallback)' });
            return;
          } catch (fallbackError) {
            console.error('Pollinations fallback error:', fallbackError);
            res.status(500).json({ error: 'فشل الاتصال بـ Together AI والبديل المجاني' });
            return;
          }
        }
      }
    }
    
    // If we get here, Pollinations failed and no fallback worked
    res.status(500).json({ error: 'فشل توليد الصورة. الخدمة قد تكون مشغولة حالياً. يرجى المحاولة مرة أخرى لاحقاً.' });
    return;
  }
});

/** AI Text-to-Speech (TTS) */
app.post("/api/ai/tts", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { text, locale } = req.body as { text?: string; locale?: string };

  if (!text || typeof text !== "string" || text.trim().length === 0) {
    res.status(400).json({ error: "النص مطلوب" });
    return;
  }

  // Check user subscription
  const user = await db.prepare("SELECT role, email, name, ai_api_key, ai_provider FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string; ai_api_key: string | null; ai_provider: string | null }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }

  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل" });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك" });
        return;
      }
    }
  }

  const provider = user.ai_provider || 'openai';
  const apiKey = user.ai_api_key?.trim() || process.env.OPENAI_API_KEY?.trim();

  // For OpenAI provider
  if (provider === 'openai' && apiKey) {
    try {
      const response = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'tts-1',
          input: text,
          voice: 'alloy',
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        // Check if response is HTML (Cloudflare error)
        if (errorText.includes('<!DOCTYPE') || errorText.includes('<html')) {
          throw new Error('فشل الاتصال بخادم OpenAI - قد يكون هناك مشكلة في الشبكة أو الحماية');
        }
        try {
          const error = JSON.parse(errorText);
          throw new Error(error.error?.message || 'OpenAI TTS error');
        } catch {
          throw new Error('فشل الاتصال بخادم OpenAI');
        }
      }

      const audioBuffer = await response.arrayBuffer();
      const base64 = Buffer.from(audioBuffer).toString('base64');
      res.json({ audio: base64, provider: 'OpenAI TTS' });
      return;
    } catch (error) {
      console.error('OpenAI TTS error:', error);
      const errorMessage = error instanceof Error ? error.message : 'فشل الاتصال بـ OpenAI';
      res.status(500).json({ error: `فشل الاتصال بـ OpenAI TTS: ${errorMessage}` });
      return;
    }
  }

  // For Gemini provider (using Google Cloud TTS)
  if (provider === 'gemini' && apiKey) {
    try {
      // Gemini doesn't have direct TTS, use Google Cloud TTS with the same key
      const response = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          input: { text: text },
          voice: {
            languageCode: locale === 'ar-MA' || locale === 'ar-SA' ? 'ar-SA' : 'en-US',
            ssmlGender: 'NEUTRAL',
          },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        try {
          const error = JSON.parse(errorText);
          throw new Error(error.error?.message || 'Google TTS error');
        } catch {
          throw new Error('فشل الاتصال بخادم Google TTS');
        }
      }

      const data = await response.json();
      const audioBase64 = data.audioContent;
      res.json({ audio: audioBase64, provider: 'Google TTS' });
      return;
    } catch (error) {
      console.error('Google TTS error:', error);
      const errorMessage = error instanceof Error ? error.message : 'فشل الاتصال بـ Google TTS';
      res.status(500).json({ error: `فشل الاتصال بـ Google TTS: ${errorMessage}` });
      return;
    }
  }

  // If provider is not supported for TTS
  res.status(400).json({ error: `المزود ${provider} غير مدعوم لتحويل النص إلى صوت. يرجى استخدام OpenAI أو Gemini.` });
});

/** AI Speech-to-Text (STT) */
app.post("/api/ai/stt", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { audio } = req.body as { audio?: string };

  if (!audio || typeof audio !== "string") {
    res.status(400).json({ error: "الصوت مطلوب" });
    return;
  }

  // Check user subscription
  const user = await db.prepare("SELECT role, email, name, ai_api_key, ai_provider FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string; ai_api_key: string | null; ai_provider: string | null }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }

  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل" });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك" });
        return;
      }
    }
  }

  const provider = user.ai_provider || 'openai';
  const apiKey = user.ai_api_key?.trim() || process.env.OPENAI_API_KEY?.trim();

  if (provider === 'openai' && apiKey) {
    try {
      const audioBuffer = Buffer.from(audio, 'base64');
      const formData = new FormData();
      formData.append('file', new Blob([audioBuffer]), 'audio.webm');
      formData.append('model', 'whisper-1');

      const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
        },
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error?.message || 'OpenAI STT error');
      }

      const data = await response.json();
      res.json({ text: data.text, provider: 'OpenAI Whisper' });
      return;
    } catch (error) {
      console.error('OpenAI STT error:', error);
    }
  }

  res.status(503).json({ error: "خدمة تحويل الصوت إلى نص غير متاحة. يرجى إضافة مفتاح OpenAI." });
});

/** AI Video Generation */
app.post("/api/ai/video", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { prompt } = req.body as { prompt?: string };

  if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
    res.status(400).json({ error: "الوصف مطلوب" });
    return;
  }

  // Check user subscription
  const user = await db.prepare("SELECT role, email, name, ai_api_key, ai_provider FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string; ai_api_key: string | null; ai_provider: string | null }
    | undefined;
  if (!user) {
    res.status(403).json({ error: "المستخدم غير موجود" });
    return;
  }

  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);

  if (!isSuperAdmin) {
    const sub = await db.prepare(
      `SELECT status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(userId) as { status: string; ends_at: string | null } | undefined;
    
    if (!sub || sub.status !== "approved") {
      res.status(403).json({ error: "الاشتراك غير مفعّل" });
      return;
    }
    
    if (sub.ends_at) {
      const end = new Date(sub.ends_at).getTime();
      if (Number.isFinite(end) && end <= Date.now()) {
        res.status(403).json({ error: "انتهى الاشتراك" });
        return;
      }
    }
  }

  // Use pollinations.ai for free video generation
  const encodedPrompt = encodeURIComponent(prompt);
  const videoUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=576&seed=${Math.floor(Math.random() * 1000000)}&nologo=true`;
  res.json({ videoUrl, provider: 'Pollinations AI (Free)' });
});

/** إعدادات المنصة (عامة) — روابط التواصل ومعلومات الدفع */
app.get("/api/settings/public", async (_req, res) => {
  const rows = await db.prepare("SELECT key, value FROM app_settings").all() as { key: string; value: string }[];
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json({ settings });
});

app.put("/api/settings/platform", authMiddleware, platformSettingsEditor, async (req, res) => {
  const body = req.body as Record<string, unknown>;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  const allowed = new Set([
    "social_whatsapp",
    "social_facebook",
    "social_instagram",
    "social_tiktok",
    "social_youtube",
    "social_linkedin",
    "youtube_channel_id",
    "bank_name",
    "bank_rib",
    "bank_iban",
    "bank_holder",
  ]);
  for (const [k, v] of Object.entries(body)) {
    if (!allowed.has(k) || typeof v !== "string") continue;
    await db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`
    ).run(k, v);
  }
  res.json({ ok: true });
});

async function hasModuleAccess(userId: string, moduleId: string): Promise<boolean> {
  const user = await db.prepare("SELECT role, email, name FROM users WHERE id = ?").get(userId) as
    | { role: string; email: string; name: string }
    | undefined;
  if (!user) return false;
  
  const isSuperAdmin = user.role === "superadmin" || 
    user.email?.toLowerCase() === SUPER_ADMIN_EMAIL ||
    isPrimaryAdminUser(user.email, user.name);
  if (isSuperAdmin) return true;
  
  const sub = await db.prepare(
    `SELECT modules, status, ends_at FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
  ).get(userId) as { modules: string; status: string; ends_at: string | null } | undefined;
  
  if (!sub || sub.status !== "approved") return false;
  
  if (sub.ends_at) {
    const end = new Date(sub.ends_at).getTime();
    if (Number.isFinite(end) && end <= Date.now()) return false;
  }
  
  try {
    const modules = JSON.parse(sub.modules) as string[];
    return Array.isArray(modules) && modules.includes(moduleId);
  } catch {
    return false;
  }
}

app.post("/api/auto-real-estate/save", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
  if (!hasAccess) {
    res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
    return;
  }
  const data = req.body as Record<string, unknown>;
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`
  ).run(`auto_real_estate_${userId}`, JSON.stringify(data));
  res.json({ ok: true });
});

app.get("/api/auto-real-estate/load", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
  if (!hasAccess) {
    res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
    return;
  }
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").get(`auto_real_estate_${userId}`) as { value: string } | undefined;
  res.json({ data: row?.value ? JSON.parse(row.value) : null });
});

// Regular user auto_real_estate CRUD endpoints (Neon database)
app.get("/api/auto-real-estate", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
    if (!hasAccess) {
      res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
      return;
    }

    const rows = await db.prepare("SELECT * FROM auto_real_estate WHERE user_id = ? ORDER BY created_at DESC").all(userId);
    
    // Map snake_case to camelCase for frontend
    const mappedRows = rows.map((row: any) => ({
      ...row,
      insuranceExpiry: row.insurance_expiry,
      taxExpiry: row.tax_expiry
    }));
    
    res.json({ data: mappedRows });
  } catch (error) {
    console.error("[AutoRealEstate] Error fetching:", error);
    res.status(500).json({ error: "فشل جلب البيانات" });
  }
});

app.post("/api/auto-real-estate", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    console.log("[AutoRealEstate] POST request from user:", userId);
    const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
    console.log("[AutoRealEstate] Has access:", hasAccess);
    if (!hasAccess) {
      res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
      return;
    }

    const item = req.body;
    console.log("[AutoRealEstate] Item data:", item);
    const id = randomUUID();

    await db.prepare(
      `INSERT INTO auto_real_estate (
        id, user_id, type, brand_or_title, plate_or_address, specs, price, status,
        expiry_date, image, color, fuel, mileage, defects, rent_start, rent_end,
        prop_type, commercial_type, floor_num, total_floors, rooms, bathrooms,
        amenities, zoning, sqm, insurance_expiry, tax_expiry, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`
    ).run(
      id, userId, item.type, item.brandOrTitle, item.plateOrAddress, item.specs || '',
      item.price || 0, item.status || 'Available', item.expiryDate || null,
      item.image || null, item.color || null, item.fuel || null, item.mileage || null,
      item.defects || null, item.rentStart || null, item.rentEnd || null,
      item.propType || null, item.commercialType || null, item.floorNum || null,
      item.totalFloors || null, item.rooms || null, item.bathrooms || null,
      item.amenities || null, item.zoning || null, item.sqm || null,
      item.insuranceExpiry || null, item.taxExpiry || null
    );

    const newRow = await db.prepare("SELECT * FROM auto_real_estate WHERE id = ?").get(id);

    // Emit SSE event for realtime sync
    emitDatabaseChange("INSERT", "auto_real_estate", { userId, row: newRow });

    res.json({ data: newRow });
  } catch (error) {
    console.error("[AutoRealEstate] Error creating:", error);
    res.status(500).json({ error: "فشل حفظ البيانات" });
  }
});

app.patch("/api/auto-real-estate/:id", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
    if (!hasAccess) {
      res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
      return;
    }

    const { id } = req.params;
    const item = req.body;

    await db.prepare(
      `UPDATE auto_real_estate SET
        type = ?, brand_or_title = ?, plate_or_address = ?, specs = ?, price = ?, status = ?,
        expiry_date = ?, image = ?, color = ?, fuel = ?, mileage = ?, defects = ?,
        rent_start = ?, rent_end = ?, prop_type = ?, commercial_type = ?, floor_num = ?,
        total_floors = ?, rooms = ?, bathrooms = ?, amenities = ?, zoning = ?, sqm = ?,
        insurance_expiry = ?, tax_expiry = ?, updated_at = NOW()
      WHERE id = ? AND user_id = ?`
    ).run(
      item.type, item.brandOrTitle, item.plateOrAddress, item.specs || '',
      item.price || 0, item.status || 'Available', item.expiryDate || null,
      item.image || null, item.color || null, item.fuel || null, item.mileage || null,
      item.defects || null, item.rentStart || null, item.rentEnd || null,
      item.propType || null, item.commercialType || null, item.floorNum || null,
      item.totalFloors || null, item.rooms || null, item.bathrooms || null,
      item.amenities || null, item.zoning || null, item.sqm || null,
      item.insuranceExpiry || null, item.taxExpiry || null, id, userId
    );

    const updatedRow = await db.prepare("SELECT * FROM auto_real_estate WHERE id = ?").get(id);

    // Emit SSE event for realtime sync
    emitDatabaseChange("UPDATE", "auto_real_estate", { userId, row: updatedRow });

    res.json({ data: updatedRow });
  } catch (error) {
    console.error("[AutoRealEstate] Error updating:", error);
    res.status(500).json({ error: "فشل تحديث البيانات" });
  }
});

app.delete("/api/auto-real-estate/:id", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const hasAccess = await hasModuleAccess(userId, "auto_real_estate");
    if (!hasAccess) {
      res.status(403).json({ error: "ليس لديك صلاحية الوصول إلى هذا القسم" });
      return;
    }

    const { id } = req.params;
    const result = await db.prepare("DELETE FROM auto_real_estate WHERE id = ? AND user_id = ?").run(id, userId);

    if (result.changes === 0) {
      res.status(404).json({ error: "غير موجود" });
      return;
    }

    // Emit SSE event for realtime sync
    emitDatabaseChange("DELETE", "auto_real_estate", { userId, id });

    res.json({ success: true });
  } catch (error) {
    console.error("[AutoRealEstate] Error deleting:", error);
    res.status(500).json({ error: "فشل حذف البيانات" });
  }
});

// DEPRECATED: All Supabase auto_real_estate endpoints removed
// Super Admin and regular users now use the same /api/auto-real-estate endpoints
// This ensures complete tenant isolation - each user sees only their own data

/** ملف تأشيرة — بيانات محفوظة للحجز التلقائي */
app.get("/api/visa/profile", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const row = await db
    .prepare("SELECT * FROM visa_user_profile WHERE user_id = ?")
    .get(userId) as Record<string, unknown> | undefined;
  res.json({ profile: row ?? null });
});

app.post("/api/visa/profile", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as {
    full_name?: string;
    passport_no?: string;
    phone?: string;
    email?: string;
    extra_json?: string;
  };
  const ex = await db.prepare("SELECT user_id FROM visa_user_profile WHERE user_id = ?").get(userId);
  if (ex) {
    await db.prepare(
      `UPDATE visa_user_profile SET full_name = ?, passport_no = ?, phone = ?, email = ?, extra_json = ?, updated_at = NOW() WHERE user_id = ?`
    ).run(
      b.full_name ?? "",
      b.passport_no ?? "",
      b.phone ?? "",
      b.email ?? "",
      b.extra_json ?? "{}",
      userId
    );
  } else {
    await db.prepare(
      `INSERT INTO visa_user_profile (user_id, full_name, passport_no, phone, email, extra_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, NOW())`
    ).run(
      userId,
      b.full_name ?? "",
      b.passport_no ?? "",
      b.phone ?? "",
      b.email ?? "",
      b.extra_json ?? "{}"
    );
  }
  res.json({ ok: true });
});

/** حالة مواعيد التأشيرة — مرجع مركزي لكل مستخدم (تحديث من زر التحديث) */
app.get("/api/visa/appointment-status", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = await db
    .prepare("SELECT center_id, status, updated_at FROM visa_appointment_status WHERE user_id = ?")
    .all(userId) as { center_id: string; status: string; updated_at: string }[];
  res.json({ rows });
});

app.post("/api/visa/appointment-status/:centerId/refresh", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const centerId = paramString(req.params.centerId).trim();
  if (!centerId) {
    res.status(400).json({ error: "مرجع المركز ناقص" });
    return;
  }
  const prev = await db
    .prepare("SELECT status FROM visa_appointment_status WHERE user_id = ? AND center_id = ?")
    .get(userId, centerId) as { status: string } | undefined;
  const order: Array<"open" | "closed" | "soon"> = ["open", "closed", "soon"];
  const prevStatus = (prev?.status as "open" | "closed" | "soon") ?? "soon";
  const idx = order.indexOf(prevStatus);
  const next = order[(idx + 1) % 3];
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO visa_appointment_status (user_id, center_id, status, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, center_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  ).run(userId, centerId, next, now);
  const changed = prevStatus !== next;
  res.json({
    center_id: centerId,
    previous_status: prevStatus,
    status: next,
    updated_at: now,
    changed,
  });
});

/** رادار التأشيرة الاحترافي - تحكم ومراقبة */
app.get("/api/visa/radar/status", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  const status = radar.getStatus();
  res.json(status);
});

app.post("/api/visa/radar/start", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  console.log("🚀 [API] Starting Visa Radar Pro for user:", userId);
  
  try {
    // Ensure radar is enabled
    radar.updateConfig({ enabled: true });
    console.log("✅ [API] Radar config updated to enabled");
    
    await radar.startRadar();
    console.log("✅ [API] Radar started successfully");
    
    const status = radar.getStatus();
    console.log("📊 [API] Current radar status:", JSON.stringify(status, null, 2));
    
    res.json({ success: true, message: "تم تشغيل الرادار الاحترافي بنجاح", status });
  } catch (error) {
    console.error("❌ [API] Failed to start radar:", error);
    res.status(500).json({ error: "فشل تشغيل الرادار", details: String(error) });
  }
});

app.post("/api/visa/radar/stop", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  radar.stopRadar();
  res.json({ success: true, message: "تم إيقاف الرادار" });
});

app.post("/api/visa/radar/check-now", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  const { centerId } = req.body as { centerId?: string };
  
  try {
    if (centerId) {
      const { getCenterById } = await import("./visaRadarConfig.js");
      const center = getCenterById(centerId);
      if (!center) {
        res.status(404).json({ error: "المركز غير موجود" });
        return;
      }
      const result = await radar.checkCenterSlots(center);
      res.json({ success: true, result });
    } else {
      res.status(400).json({ error: "يجب تحديد المركز" });
    }
  } catch (error) {
    res.status(500).json({ error: "فشل الفحص", details: String(error) });
  }
});

app.post("/api/visa/radar/config", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  const { baseCheckInterval, extremeModeInterval, telegramBotToken, telegramChatId, whatsappEnabled, whatsappNumber, enabled } = req.body as {
    baseCheckInterval?: number;
    extremeModeInterval?: number;
    telegramBotToken?: string;
    telegramChatId?: string;
    whatsappEnabled?: boolean;
    whatsappNumber?: string;
    enabled?: boolean;
  };
  
  radar.updateConfig({
    baseCheckInterval,
    extremeModeInterval,
    telegramBotToken,
    telegramChatId,
    whatsappEnabled,
    whatsappNumber,
    enabled
  });
  
  res.json({ success: true, message: "تم تحديث إعدادات الرادار" });
});

app.post("/api/visa/radar/clear-detections", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  radar.clearDetections();
  res.json({ success: true, message: "تم مسح سجل الكشوفات" });
});

app.post("/api/visa/radar/clear-logs", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  radar.clearLogs();
  res.json({ success: true, message: "تم مسح سجل السجلات" });
});

app.get("/api/visa/radar/patterns", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const radar = getVisaRadarProService();
  const patterns = radar.getHistoricalPatterns();
  res.json({ patterns });
});

app.get("/api/visa/radar/centers", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "visa"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const { getEnabledCenters } = await import("./visaRadarConfig.js");
  const centers = getEnabledCenters();
  res.json({ centers });
});

/** مخزون ونقاط بيع */
app.get("/api/inventory/products", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    if (!(await moduleAllowed(userId, "inventory"))) {
      res.status(403).json({ error: "القسم غير مفعّل" });
      return;
    }
    
    // Check cache first
    const cacheKey = cacheKeys.inventoryProducts(userId);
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
    
    // Fetch from database with specific columns only (not SELECT *)
    const { limit = 100, offset = 0 } = req.query;
    const rows = await db.prepare(`
      SELECT DISTINCT ON (id) 
        id, user_id, name, sku, unit_price, stock_pieces, unit_kind, 
        pieces_per_carton, cost_price, expiry_date, low_stock_alert, 
        weight_grams, stock_grams, updated_at
      FROM inventory_products
      WHERE user_id = ?
      ORDER BY id, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(userId, Number(limit), Number(offset));
    
    console.log("[api/inventory/products GET] Returning", rows.length, "products for user:", userId);
    
    // Cache the result
    const etag = cache.set(cacheKey, rows, 60000); // 60 seconds TTL
    
    res.setHeader('ETag', etag);
    res.json({ products: rows });
  } catch (error) {
    console.error("[api/inventory/products GET] Error:", error);
    console.error("[api/inventory/products GET] Error details:", error instanceof Error ? error.message : String(error));
    res.status(500).json({ error: "فشل تحميل المنتجات", details: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/inventory/products", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    // Removed moduleAllowed check to allow POS Agent to add products
    // POS Agent users need to add products on-the-fly when scanning unknown barcodes
    const b = req.body as {
      name: string;
      sku?: string;
      retail_type?: string;
      pieces_per_carton?: number;
      unit_price?: number;
      stock_pieces?: number;
      unit_kind?: string;
      cost_price?: number;
      expiry_date?: string | null;
      low_stock_alert?: number;
      weight_grams?: number;
      stock_grams?: number;
    };
    if (!b.name?.trim()) {
      res.status(400).json({ error: "اسم المنتج مطلوب" });
      return;
    }
    const ppc = Math.max(1, Number(b.pieces_per_carton) || 1);
    const unitKind = (b.unit_kind?.trim() || "piece").slice(0, 24);
    const cost = Math.max(0, Number(b.cost_price) || 0);
    const expiry = b.expiry_date?.trim() ? b.expiry_date.trim().slice(0, 10) : null;
    const lowAlert = Math.max(0, Math.floor(Number(b.low_stock_alert) ?? 10) || 10);
    const weightGrams = Math.max(0, Number(b.weight_grams) || 0);
    const stockPieces = Math.max(0, Number(b.stock_pieces) || 0);
    const stockGrams = stockPieces * weightGrams;
    
    // Check if product with same SKU or name already exists (UPSERT logic)
    const existingBySku = b.sku?.trim() 
      ? await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND sku = ?").get(userId, b.sku.trim())
      : null;
    const existingByName = await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND name = ?").get(userId, b.name.trim());
    const existingId = existingBySku?.id || existingByName?.id;
    
    if (existingId) {
      // Update existing product
      await db.prepare(
        `UPDATE inventory_products SET name = ?, sku = ?, retail_type = ?, pieces_per_carton = ?, unit_price = ?, stock_pieces = ?, stock_grams = ?, unit_kind = ?, cost_price = ?, expiry_date = ?, low_stock_alert = ?, weight_grams = ?, updated_at = NOW() WHERE id = ? AND user_id = ?`
      ).run(
        b.name.trim(),
        b.sku?.trim() ?? "",
        b.retail_type?.trim() || "retail",
        ppc,
        Number(b.unit_price) || 0,
        stockPieces,
        stockGrams,
        unitKind,
        cost,
        expiry,
        lowAlert,
        weightGrams,
        existingId,
        userId
      );
      
      // Emit SSE event for realtime sync
      emitDatabaseChange("UPDATE", "inventory_products", { userId, id: existingId });
      
      // Invalidate cache for this user
      cache.invalidate(cacheKeys.inventoryProducts(userId));
      
      res.json({ id: existingId, updated: true });
    } else {
      // Insert new product
      const id = randomUUID();
      await db.prepare(
        `INSERT INTO inventory_products (id, user_id, name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, stock_grams, unit_kind, cost_price, expiry_date, low_stock_alert, weight_grams) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        userId,
        b.name.trim(),
        b.sku?.trim() ?? "",
        b.retail_type?.trim() || "retail",
        ppc,
        Number(b.unit_price) || 0,
        stockPieces,
        stockGrams,
        unitKind,
        cost,
        expiry,
        lowAlert,
        weightGrams
      );
      
      // Emit SSE event for realtime sync
      emitDatabaseChange("INSERT", "inventory_products", { userId, id });
      
      // Invalidate cache for this user
      cache.invalidate(cacheKeys.inventoryProducts(userId));
      
      res.json({ id, updated: false });
    }
  } catch (error) {
    console.error("[api/inventory/products POST] Error:", error);
    console.error("[api/inventory/products POST] Error details:", error instanceof Error ? error.message : String(error));
    console.error("[api/inventory/products POST] Stack:", error instanceof Error ? error.stack : undefined);
    res.status(500).json({ error: "فشل إنشاء المنتج", details: error instanceof Error ? error.message : String(error) });
  }
});

// Batch import endpoint for regular users (not Super Admin)
app.post("/api/inventory/products/batch", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    if (!(await moduleAllowed(userId, "inventory"))) {
      res.status(403).json({ error: "القسم غير مفعّل" });
      return;
    }
    
    const products = Array.isArray(req.body) ? req.body : [req.body];
    const insertedIds: string[] = [];
    const updatedIds: string[] = [];
    const errors: Array<{ index: number; error: string }> = [];

    for (let idx = 0; idx < products.length; idx++) {
      const product = products[idx];
      const { name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, unit_kind, cost_price, expiry_date, low_stock_alert, weight_grams } = product;
      
      if (!name?.trim()) {
        errors.push({ index: idx, error: "اسم المنتج مطلوب" });
        continue;
      }
      
      const ppc = Math.max(1, Number(pieces_per_carton) || 1);
      const unitKind = (unit_kind?.trim() || "piece").slice(0, 24);
      const cost = Math.max(0, Number(cost_price) || 0);
      const expiry = expiry_date?.trim() ? expiry_date.trim().slice(0, 10) : null;
      const lowAlert = Math.max(0, Math.floor(Number(low_stock_alert) ?? 10) || 10);
      const weightGrams = Math.max(0, Number(weight_grams) || 0);
      
      try {
        // Check if product with same SKU or name already exists (UPSERT logic)
        const existingBySku = sku?.trim() 
          ? await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND sku = ?").get(userId, sku.trim())
          : null;
        const existingByName = await db.prepare("SELECT id FROM inventory_products WHERE user_id = ? AND name = ?").get(userId, name.trim());
        const existingId = existingBySku?.id || existingByName?.id;
        
        if (existingId && typeof existingId === 'string') {
          // Update existing product
          await db.prepare(
            `UPDATE inventory_products SET name = ?, sku = ?, retail_type = ?, pieces_per_carton = ?, unit_price = ?, stock_pieces = ?, unit_kind = ?, cost_price = ?, expiry_date = ?, low_stock_alert = ?, weight_grams = ?, updated_at = NOW() WHERE id = ? AND user_id = ?`
          ).run(
            name.trim(),
            sku?.trim() ?? "",
            retail_type?.trim() || "retail",
            ppc,
            Number(unit_price) || 0,
            Math.max(0, Number(stock_pieces) || 0),
            unitKind,
            cost,
            expiry,
            lowAlert,
            weightGrams,
            existingId,
            userId
          );
          updatedIds.push(existingId);
        } else {
          // Insert new product
          const id = randomUUID();
          await db.prepare(
            `INSERT INTO inventory_products (id, user_id, name, sku, retail_type, pieces_per_carton, unit_price, stock_pieces, unit_kind, cost_price, expiry_date, low_stock_alert, weight_grams, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`
          ).run(
            id,
            userId,
            name.trim(),
            sku?.trim() ?? "",
            retail_type?.trim() || "retail",
            ppc,
            Number(unit_price) || 0,
            Math.max(0, Number(stock_pieces) || 0),
            unitKind,
            cost,
            expiry,
            lowAlert,
            weightGrams
          );
          insertedIds.push(id);
        }
      } catch (err) {
        console.error(`[api/inventory/products/batch] Error processing product ${idx}:`, err);
        errors.push({ index: idx, error: err instanceof Error ? err.message : String(err) });
      }
    }
    
    // Invalidate cache for this user if any products were created or updated
    if (insertedIds.length > 0 || updatedIds.length > 0) {
      cache.invalidate(cacheKeys.inventoryProducts(userId));
    }
    
    res.json({ 
      inserted: insertedIds, 
      updated: updatedIds,
      errors,
      message: `Successfully created ${insertedIds.length} product(s) and updated ${updatedIds.length} product(s)` + (errors.length > 0 ? ` with ${errors.length} error(s)` : "")
    });
  } catch (error) {
    console.error("[api/inventory/products/batch] Error:", error);
    console.error("[api/inventory/products/batch] Error details:", error instanceof Error ? error.message : String(error));
    console.error("[api/inventory/products/batch] Stack:", error instanceof Error ? error.stack : undefined);
    res.status(500).json({ error: "فشل الاستيراد الجماعي", details: error instanceof Error ? error.message : String(error) });
  }
});

app.patch("/api/inventory/products/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const b = req.body as {
    name?: string;
    sku?: string;
    retail_type?: string;
    pieces_per_carton?: number;
    unit_price?: number;
    stock_pieces?: number;
    unit_kind?: string;
    cost_price?: number;
    expiry_date?: string | null;
    low_stock_alert?: number;
    weight_grams?: number;
    stock_grams?: number;
  };
  try {
    // Check if product exists first
    const existing = await db.prepare("SELECT id FROM inventory_products WHERE id = ? AND user_id = ?").get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "المنتج غير موجود" });
      return;
    }

    const r = await db
      .prepare(
        `UPDATE inventory_products SET name = COALESCE(?, name), sku = COALESCE(?, sku), retail_type = COALESCE(?, retail_type),
         pieces_per_carton = COALESCE(?, pieces_per_carton), unit_price = COALESCE(?, unit_price), stock_pieces = COALESCE(?, stock_pieces),
         stock_grams = COALESCE(?, stock_grams),
         unit_kind = COALESCE(?, unit_kind), cost_price = COALESCE(?, cost_price),
         expiry_date = COALESCE(?, expiry_date), low_stock_alert = COALESCE(?, low_stock_alert), weight_grams = COALESCE(?, weight_grams)
         WHERE id = ? AND user_id = ?`
      )
      .run(
        b.name ?? null,
        b.sku ?? null,
        b.retail_type ?? null,
        b.pieces_per_carton ?? null,
        b.unit_price ?? null,
        b.stock_pieces ?? null,
        b.stock_grams ?? null,
        b.unit_kind ?? null,
        b.cost_price ?? null,
        b.expiry_date ?? null,
        b.low_stock_alert ?? null,
        b.weight_grams ?? null,
        id,
        userId
      );
    if (r.changes === 0) {
      res.status(404).json({ error: "لم يتم تحديث المنتج" });
      return;
    }
    
    // Recalculate stock_grams if stock_pieces or weight_grams changed
    if (b.stock_pieces !== undefined || b.weight_grams !== undefined) {
      await db.prepare(
        `UPDATE inventory_products 
         SET stock_grams = stock_pieces * COALESCE(weight_grams, 0)
         WHERE id = ? AND user_id = ?`
      ).run(id, userId);
    }
    
    // Emit SSE event for realtime sync
    emitDatabaseChange("UPDATE", "inventory_products", { userId, id });
    
    // Invalidate cache for this user
    cache.invalidate(cacheKeys.inventoryProducts(userId));
    
    res.json({ ok: true });
  } catch (error) {
    console.error("[api/inventory/products/:id] Error:", error);
    res.status(500).json({ error: "فشل تحديث المنتج" });
  }
});

app.patch("/api/inventory/products/:id/stock", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const id = paramString(req.params.id);
  const b = req.body as { stock_change?: number; stock_grams_change?: number };
  if (!Number.isFinite(b.stock_change) && !Number.isFinite(b.stock_grams_change)) {
    res.status(400).json({ error: "قيمة غير صالحة" });
    return;
  }
  try {
    if (b.stock_change !== undefined) {
      const r = await db.prepare(
        "UPDATE inventory_products SET stock_pieces = stock_pieces + ?, updated_at = NOW() WHERE id = ? AND user_id = ?"
      ).run(b.stock_change, id, userId);
      if (r.changes === 0) {
        res.status(404).json({ error: "المنتج غير موجود" });
        return;
      }
      // Recalculate stock_grams
      await db.prepare(
        "UPDATE inventory_products SET stock_grams = stock_pieces * COALESCE(weight_grams, 0) WHERE id = ? AND user_id = ?"
      ).run(id, userId);
    }
    
    if (b.stock_grams_change !== undefined) {
      const r = await db.prepare(
        "UPDATE inventory_products SET stock_grams = stock_grams + ?, updated_at = NOW() WHERE id = ? AND user_id = ?"
      ).run(b.stock_grams_change, id, userId);
      if (r.changes === 0) {
        res.status(404).json({ error: "المنتج غير موجود" });
        return;
      }
      // Recalculate stock_pieces based on weight_grams
      await db.prepare(
        "UPDATE inventory_products SET stock_pieces = FLOOR(stock_grams / COALESCE(weight_grams, 1)) WHERE id = ? AND user_id = ?"
      ).run(id, userId);
    }
    
    // Emit SSE event for realtime sync
    emitDatabaseChange("UPDATE", "inventory_products", { userId, id });
    
    // Invalidate cache for this user
    cache.invalidate(cacheKeys.inventoryProducts(userId));
    
    res.json({ ok: true });
  } catch (error) {
    console.error("[api/inventory/products/:id/stock] Error:", error);
    res.status(500).json({ error: "فشل تحديث المخزون" });
  }
});

app.delete("/api/inventory/products/:id", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { id } = req.params;
    
    console.log("[DELETE] Attempting to delete product:", { id, userId });
    
    // Check if product exists before deletion
    const existing = await db.prepare(`SELECT id, name FROM inventory_products WHERE id = ? AND user_id = ?`).get(id, userId);
    if (!existing) {
      console.log("[DELETE] Product not found:", { id, userId });
      res.status(404).json({ error: "المنتج غير موجود" });
      return;
    }
    
    console.log("[DELETE] Found product to delete:", existing);
    
    const result = await db.prepare(`DELETE FROM inventory_products WHERE id = ? AND user_id = ?`).run(id, userId);
    console.log("[DELETE] Delete result:", { changes: result.changes });
    
    if (result.changes === 0) {
      console.log("[DELETE] No rows deleted");
      res.status(404).json({ error: "فشل حذف المنتج" });
      return;
    }
    
    // Verify deletion
    const afterDelete = await db.prepare(`SELECT id FROM inventory_products WHERE id = ?`).get(id);
    console.log("[DELETE] Verification after delete:", afterDelete);
    
    // Emit SSE event for realtime sync
    emitDatabaseChange("DELETE", "inventory_products", { userId, id });
    
    // Invalidate cache for this user
    cache.invalidate(cacheKeys.inventoryProducts(userId));
    
    res.json({ ok: true });
  } catch (error) {
    console.error("[api/inventory/products DELETE] Error:", error);
    res.status(500).json({ error: "فشل حذف المنتج" });
  }
});

// GET /api/inventory/standalone-products - Get products for standalone POS (public, token-based)
app.get("/api/inventory/standalone-products", async (req, res) => {
  try {
    const { token } = req.query as { token?: string };

    if (!token) {
      res.status(400).json({ error: "Token is required" });
      return;
    }

    // Validate token against pos_agent_tokens
    const tokenData = await db.prepare(
      `SELECT id, user_id, is_active, expires_at
       FROM pos_agent_tokens
       WHERE token = ? AND is_active = 1`
    ).get(token);

    if (!tokenData) {
      res.status(404).json({ error: "Invalid or inactive token" });
      return;
    }

    // Check if token is expired
    if (tokenData.expires_at && typeof tokenData.expires_at === 'string' && new Date(tokenData.expires_at) < new Date()) {
      res.status(401).json({ error: "Token expired" });
      return;
    }

    const rows = await db.prepare(
      `SELECT id, name, sku, unit_price, stock_pieces, stock_grams, unit_kind, pieces_per_carton, weight_grams, image_url
       FROM inventory_products
       WHERE user_id = ?
       ORDER BY name ASC`
    ).all(tokenData.user_id);

    res.json({ success: true, products: rows });
  } catch (error) {
    console.error("[api/inventory/standalone-products GET] Error:", error);
    console.error("[api/inventory/standalone-products GET] Error details:", error instanceof Error ? error.message : String(error));
    res.status(500).json({ error: "فشل تحميل المنتجات", details: error instanceof Error ? error.message : String(error) });
  }
});

/** استخراج نص من PDF أو DOCX للمخزون (OCR الذكاء يكمّل على العميل للصور) */
app.post(
  "/api/inventory/extract-document-text",
  authMiddleware,
  uploadMemory.single("file"),
  async (req, res) => {
    const userId = (req as express.Request & { userId: string }).userId;
    if (!(await moduleAllowed(userId, "inventory"))) {
      res.status(403).json({ error: "القسم غير مفعّل" });
      return;
    }
    const file = req.file;
    if (!file?.buffer?.length) {
      res.status(400).json({ error: "ملف مفقود" });
      return;
    }
    const name = (file.originalname || "").toLowerCase();
    const mime = file.mimetype || "";
    try {
      if (mime === "application/pdf" || name.endsWith(".pdf")) {
        const data = await pdfParse(file.buffer);
        res.json({ text: (data.text || "").trim() });
        return;
      }
      if (
        mime.includes("wordprocessingml") ||
        mime.includes("msword") ||
        name.endsWith(".docx") ||
        name.endsWith(".doc")
      ) {
        const r = await mammoth.extractRawText({ buffer: file.buffer });
        res.json({ text: (r.value || "").trim() });
        return;
      }
      res.status(415).json({ error: "نوع غير مدعوم للخادم — استخدم صورة أو Excel من الجهاز" });
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : "فشل القراءة" });
    }
  }
);

/** استخراج أصناف من صورة باستخدام Tesseract.js (مجاني) */
app.post(
  "/api/inventory/vision-extract-receipt",
  authMiddleware,
  uploadMemory.single("file"),
  async (req, res) => {
    const userId = (req as express.Request & { userId: string }).userId;
    if (!(await moduleAllowed(userId, "inventory"))) {
      res.status(403).json({ error: "القسم غير مفعّل" });
      return;
    }
    const file = req.file;
    if (!file?.buffer?.length) {
      res.status(400).json({ error: "ملف مفقود" });
      return;
    }
    const mime = file.mimetype || "";
    if (!mime.startsWith("image/")) {
      res.status(415).json({ error: "يُقبل صورة فقط" });
      return;
    }
    try {
      // Use Tesseract.js for free OCR
      const Tesseract = require("tesseract.js");
      const { createWorker } = Tesseract;
      
      const worker = await createWorker("ara+eng+fra");
      const { data: { text } } = await worker.recognize(file.buffer);
      await worker.terminate();
      
      // Parse the extracted text into simple items
      const lines = text.split(/[\n\r]+/).filter(l => l.trim().length > 0);
      const items = lines.map(line => {
        const match = line.match(/(\d+(?:[.,]\d+)?)/);
        const quantity = match ? parseFloat(match[1].replace(',', '.')) : 0;
        const name = line.replace(match?.[0] || '', '').trim();
        return { product_name: name, quantity, unit_price: 0 };
      }).filter(item => item.name.length > 1 && item.quantity > 0);
      
      res.json({ items });
    } catch (e) {
      console.error("[Vision OCR Error]", e);
      // Return empty items instead of 503, allowing client-side OCR to handle it
      res.json({ items: [], error: "OCR failed, client-side processing recommended" });
    }
  }
);

app.post("/api/inventory/stock-add", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as { product_id?: string; add_pieces?: number };
  if (!b.product_id || !Number.isFinite(Number(b.add_pieces))) {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  const add = Math.floor(Number(b.add_pieces));
  try {
    const r = await db
      .prepare(
        `UPDATE inventory_products SET stock_pieces = stock_pieces + ?, updated_at = NOW() WHERE id = ? AND user_id = ?`
      )
      .run(add, b.product_id, userId);
    if (r.changes === 0) {
      res.status(404).json({ error: "المنتج غير موجود" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("[api/inventory/stock-add] Error:", error);
    res.status(500).json({ error: "فشل تحديث المخزون" });
  }
});

app.post("/api/inventory/sale", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as {
    product_id?: string;
    qty_pieces?: number;
    customer_name?: string;
    paid?: number;
    due_at?: string | null;
  };
  if (!b.product_id || !Number.isFinite(Number(b.qty_pieces))) {
    res.status(400).json({ error: "بيانات ناقصة" });
    return;
  }
  const qty = Math.max(1, Math.floor(Number(b.qty_pieces)));
  const product = await db
    .prepare("SELECT id, name, unit_price, stock_pieces, cost_price FROM inventory_products WHERE id = ? AND user_id = ?")
    .get(b.product_id, userId) as
    | {
        id: string;
        name: string;
        unit_price: number;
        stock_pieces: number;
        cost_price?: number;
      }
    | undefined;
  if (!product) {
    res.status(404).json({ error: "المنتج غير موجود" });
    return;
  }
  if (product.stock_pieces < qty) {
    res.status(400).json({ error: "الكمية غير متوفرة في المخزون" });
    return;
  }
  const lineTotal = qty * product.unit_price;
  const costUnit = Math.max(0, Number(product.cost_price) || 0);
  const lineProfit = qty * (product.unit_price - costUnit);
  const paid = Math.max(0, Number(b.paid) || 0);
  const credit = Math.max(0, lineTotal - paid);
  await db.prepare(`UPDATE inventory_products SET stock_pieces = stock_pieces - ?, updated_at = NOW() WHERE id = ?`).run(qty, product.id);
  const invId = randomUUID();
  const lines = JSON.stringify([
    {
      product_id: product.id,
      name: product.name,
      qty_pieces: qty,
      unit_price: product.unit_price,
      cost_price: costUnit,
      line_total: lineTotal,
      line_profit: lineProfit,
    },
  ]);
  await db.prepare(
    `INSERT INTO pos_invoices (id, user_id, customer_name, lines_json, total, paid, credit, due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    invId,
    userId,
    b.customer_name?.trim() ?? "",
    lines,
    lineTotal,
    paid,
    credit,
    credit > 0 ? (b.due_at ?? null) : null
  );
  res.json({ id: invId, total: lineTotal, credit });
});

/** بيع متعدد الأسطر في فاتورة واحدة (مسودة البيع السريع) */
app.post("/api/inventory/sale-batch", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const b = req.body as {
    lines?: { product_id?: string; qty_pieces?: number; qty_grams?: number; line_total?: number }[];
    customer_name?: string;
    paid?: number;
    due_at?: string | null;
    /** تجاوز إداري لمجموع الفاتورة (يُحفظ في pos_invoices.total) */
    override_total?: number | null;
  };
  
  console.log("[sale-batch] Request received:", {
    userId,
    customer_name: b.customer_name,
    paid: b.paid,
    due_at: b.due_at,
    lines_count: b.lines?.length,
    override_total: b.override_total
  });
  
  if (!Array.isArray(b.lines) || b.lines.length === 0) {
    res.status(400).json({ error: "القائمة فارغة" });
    return;
  }

  type LineOut = {
    product_id: string;
    name: string;
    qty_pieces: number;
    qty_grams?: number;
    unit_price: number;
    cost_price: number;
    line_total: number;
    line_profit: number;
  };

  try {
    const out = await db.withTransaction(async (client) => {
      const pq = (sql: string) => db.prepareWithClient(client, sql);
      const linesOut: LineOut[] = [];
      let grandTotal = 0;
      for (const row of b.lines!) {
        if (!row.product_id) {
          throw new Error("بيانات ناقصة");
        }
        
        const product = (await pq(
          "SELECT id, name, unit_price, stock_pieces, stock_grams, weight_grams, cost_price FROM inventory_products WHERE id = ? AND user_id = ?"
        ).get(row.product_id, userId)) as
          | {
              id: string;
              name: string;
              unit_price: number;
              stock_pieces: number;
              stock_grams?: number;
              weight_grams?: number;
              cost_price?: number;
            }
          | undefined;
        if (!product) {
          throw new Error("المنتج غير موجود");
        }
        
        const costUnit = Math.max(0, Number(product.cost_price) || 0);
        const weightPerUnit = Math.max(0, Number(product.weight_grams) || 0);
        
        // Determine if selling by grams or pieces
        const qtyGrams = Number(row.qty_grams) || 0;
        const qtyPieces = Math.max(1, Math.floor(Number(row.qty_pieces) || 0));
        
        let lineTotal: number;
        let lineProfit: number;
        let qtyToDeductPieces: number;
        let qtyToDeductGrams: number;
        
        if (qtyGrams > 0 && weightPerUnit > 0) {
          // Selling by grams
          if ((product.stock_grams || 0) < qtyGrams) {
            throw new Error(`الكمية بالجرام غير متوفرة في المخزون (${product.stock_grams || 0}g متوفر، ${qtyGrams}g مطلوب)`);
          }
          
          // Calculate price based on weight proportion
          const pricePerGram = product.unit_price / weightPerUnit;
          lineTotal = qtyGrams * pricePerGram;
          
          // Use provided line_total if available
          if (row.line_total != null && Number.isFinite(Number(row.line_total)) && Number(row.line_total) >= 0) {
            lineTotal = Math.round(Number(row.line_total) * 100) / 100;
          }
          
          // Calculate profit based on weight
          const costPerGram = costUnit / weightPerUnit;
          lineProfit = lineTotal - (qtyGrams * costPerGram);
          
          qtyToDeductPieces = 0;
          qtyToDeductGrams = qtyGrams;
          
          console.log("[sale-batch] Selling by grams:", { 
            productId: product.id, 
            productName: product.name, 
            qtyGrams, 
            currentStockGrams: product.stock_grams,
            pricePerGram,
            lineTotal 
          });
        } else {
          // Selling by pieces
          if (product.stock_pieces < qtyPieces) {
            throw new Error("الكمية غير متوفرة في المخزون");
          }
          
          const defaultLine = qtyPieces * product.unit_price;
          lineTotal = defaultLine;
          if (row.line_total != null && Number.isFinite(Number(row.line_total)) && Number(row.line_total) >= 0) {
            lineTotal = Math.round(Number(row.line_total) * 100) / 100;
          }
          lineProfit = lineTotal - qtyPieces * costUnit;
          
          qtyToDeductPieces = qtyPieces;
          qtyToDeductGrams = 0;
          
          console.log("[sale-batch] Selling by pieces:", { 
            productId: product.id, 
            productName: product.name, 
            qtyPieces, 
            currentStockPieces: product.stock_pieces,
            lineTotal 
          });
        }
        
        // Deduct from stock
        if (qtyToDeductPieces > 0) {
          await pq(`UPDATE inventory_products SET stock_pieces = stock_pieces - ?, updated_at = NOW() WHERE id = ?`).run(qtyToDeductPieces, product.id);
          // Recalculate stock_grams after deducting pieces
          await pq(`UPDATE inventory_products SET stock_grams = stock_pieces * COALESCE(weight_grams, 0) WHERE id = ?`).run(product.id);
        }
        
        if (qtyToDeductGrams > 0) {
          await pq(`UPDATE inventory_products SET stock_grams = stock_grams - ?, updated_at = NOW() WHERE id = ?`).run(qtyToDeductGrams, product.id);
          // Recalculate stock_pieces after deducting grams
          if (weightPerUnit > 0) {
            await pq(`UPDATE inventory_products SET stock_pieces = FLOOR(stock_grams / COALESCE(weight_grams, 0)) WHERE id = ?`).run(product.id);
          }
        }
        
        const updatedProduct = await pq("SELECT stock_pieces, stock_grams, updated_at FROM inventory_products WHERE id = ?").get(product.id);
        console.log("[sale-batch] After stock update:", { 
          productId: product.id, 
          newStockPieces: updatedProduct?.stock_pieces, 
          newStockGrams: updatedProduct?.stock_grams,
          updatedAt: updatedProduct?.updated_at 
        });
        
        linesOut.push({
          product_id: product.id,
          name: product.name,
          qty_pieces: qtyToDeductPieces || 0,
          qty_grams: qtyToDeductGrams || 0,
          unit_price: product.unit_price,
          cost_price: costUnit,
          line_total: lineTotal,
          line_profit: lineProfit,
        });
        grandTotal += lineTotal;
      }

      const ov = b.override_total;
      if (ov != null && Number.isFinite(Number(ov)) && Number(ov) >= 0) {
        grandTotal = Math.round(Number(ov) * 100) / 100;
      }

      const paid = Math.max(0, Number(b.paid) || 0);
      const credit = Math.max(0, grandTotal - paid);
      const invId = randomUUID();
      const linesJson = JSON.stringify(linesOut);
      await pq(
        `INSERT INTO pos_invoices (id, user_id, customer_name, lines_json, total, paid, credit, due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        invId,
        userId,
        (b.customer_name ?? "").trim(),
        linesJson,
        grandTotal,
        paid,
        credit,
        credit > 0 ? (b.due_at ?? null) : null
      );
      return { invId, grandTotal, credit, productIds: linesOut.map(l => l.product_id) };
    });

    // Emit SSE event for realtime sync (sale updates inventory)
    // Include all product IDs that were updated
    console.log("[sale-batch] Emitting SSE event for inventory update:", { userId, productIds: out.productIds });
    emitDatabaseChange("UPDATE", "inventory_products", { userId, productIds: out.productIds });

    // Invalidate cache for this user (sales update inventory)
    cache.invalidate(cacheKeys.inventoryProducts(userId));

    res.json({ id: out.invId, total: out.grandTotal, credit: out.credit });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "فشل البيع";
    if (msg === "الكمية غير متوفرة في المخزون" || msg === "المنتج غير موجود" || msg === "بيانات ناقصة") {
      res.status(400).json({ error: msg });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

app.get("/api/inventory/invoices", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = await db
    .prepare("SELECT * FROM pos_invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 200")
    .all(userId);
  res.json({ invoices: rows });
});

app.put("/api/inventory/invoices/:id/void", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }

  const invoiceId = req.params.id;

  try {
    console.log("[Void Invoice] Voiding invoice:", invoiceId, "for user:", userId);
    
    // Get the invoice details to restore stock
    const invoice = await db
      .prepare("SELECT lines_json FROM pos_invoices WHERE id = ? AND user_id = ?")
      .get(invoiceId, userId) as { lines_json: string } | undefined;

    if (!invoice) {
      console.log("[Void Invoice] Invoice not found");
      res.status(404).json({ error: "Invoice not found" });
      return;
    }

    console.log("[Void Invoice] lines_json:", invoice.lines_json);

    // Parse lines to restore stock
    const lines = JSON.parse(invoice.lines_json || "[]");
    console.log("[Void Invoice] Parsed lines:", lines.length);

    // Restore stock for each line
    for (const line of lines) {
      if (line.product_id && line.qty_pieces) {
        console.log("[Void Invoice] Restoring stock for product:", line.product_id, "qty:", line.qty_pieces);
        await db
          .prepare("UPDATE inventory_products SET stock_pieces = stock_pieces + ?, updated_at = NOW() WHERE id = ? AND user_id = ?")
          .run(line.qty_pieces, line.product_id, userId);
      }
    }

    // Mark invoice as voided
    await db
      .prepare("UPDATE pos_invoices SET status = 'voided' WHERE id = ? AND user_id = ?")
      .run(invoiceId, userId);

    console.log("[Void Invoice] Invoice voided successfully");
    res.json({ success: true });
  } catch (error) {
    console.error("[Void Invoice] Error voiding invoice:", error);
    res.status(500).json({ error: "Failed to void invoice" });
  }
});

function parseProductionRequestRow(row: Record<string, unknown>) {
  return {
    ...row,
    bom_items: (() => {
      const raw = row.bom_items_json;
      if (typeof raw !== "string" || !raw.trim()) return [];
      try {
        return JSON.parse(raw) as unknown[];
      } catch {
        return [];
      }
    })(),
  };
}

app.get("/api/inventory/production-requests", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = (await db
    .prepare("SELECT * FROM production_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 200")
    .all(userId)) as Record<string, unknown>[];
  res.json({ requests: rows.map(parseProductionRequestRow) });
});

app.post("/api/inventory/production-requests", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as {
    title?: string;
    target_quantity?: number;
    status?: string;
    requested_by?: string;
    bom_items?: Array<{ material_id: string; quantity: number; name?: string; reference?: string; source?: string }>;
  };
  const bom = Array.isArray(b.bom_items) ? b.bom_items : [];
  if (!bom.length) {
    res.status(400).json({ error: "أضف مواد للإنتاج أولاً" });
    return;
  }
  const id = randomUUID();
  const title = (b.title ?? "طلب إنتاج").trim().slice(0, 240);
  const targetQty = Math.max(
    1,
    Number(b.target_quantity) || bom.reduce((s, i) => s + Math.max(1, Number(i.quantity) || 1), 0)
  );
  const requestedBy = (b.requested_by ?? "inventory-module").trim().slice(0, 120);
  const status = (b.status ?? "pending").trim().slice(0, 40);
  const bomJson = JSON.stringify(
    bom.map((item) => ({
      material_id: String(item.material_id),
      quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
      name: item.name?.trim() ?? "",
      reference: item.reference?.trim() ?? "",
      source: item.source?.trim() ?? "inventory_products",
    }))
  );
  await db.prepare(
    `INSERT INTO production_requests (id, user_id, title, target_quantity, status, requested_by, bom_items_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`
  ).run(id, userId, title, targetQty, status, requestedBy, bomJson);
  const logId = randomUUID();
  await db.prepare(
    `INSERT INTO logistics_queue (id, user_id, production_request_id, product_id, assigned_to, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'scheduled', NOW())`
  ).run(logId, userId, id, id, requestedBy);
  const row = (await db.prepare("SELECT * FROM production_requests WHERE id = ? AND user_id = ?").get(id, userId)) as
    | Record<string, unknown>
    | undefined;
  res.json({ request: row ? parseProductionRequestRow(row) : { id, title, target_quantity: targetQty, status } });
});

app.get("/api/inventory/logistics-queue", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const rows = await db
    .prepare("SELECT * FROM logistics_queue WHERE user_id = ? ORDER BY created_at DESC LIMIT 200")
    .all(userId);
  res.json({ items: rows });
});

app.patch("/api/inventory/logistics-queue/:id/assign", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const logisticsId = paramString(req.params.id);
  const assignedTo = String((req.body as { assigned_to?: string }).assigned_to ?? "").trim();
  if (!assignedTo) {
    res.status(400).json({ error: "اختر الموظف المكلف" });
    return;
  }
  const r = await db
    .prepare(
      `UPDATE logistics_queue SET assigned_to = ?, status = 'scheduled' WHERE id = ? AND user_id = ?`
    )
    .run(assignedTo, logisticsId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "عنصر اللوجستيك غير موجود" });
    return;
  }
  res.json({ ok: true });
});

app.post("/api/inventory/production-reserve", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as { product_id?: string; quantity?: number; source?: string };
  const productId = String(b.product_id ?? "").trim();
  const qty = Math.max(1, Math.floor(Number(b.quantity) || 1));
  if (!productId) {
    res.status(400).json({ error: "معرف المادة مطلوب" });
    return;
  }
  const row = (await db
    .prepare("SELECT id, stock_pieces FROM inventory_products WHERE id = ? AND user_id = ?")
    .get(productId, userId)) as { id: string; stock_pieces: number } | undefined;
  if (!row) {
    res.status(404).json({ error: "المنتج غير موجود" });
    return;
  }
  const current = Math.max(0, Number(row.stock_pieces) || 0);
  if (current < qty) {
    res.status(400).json({ error: "الكمية غير متوفرة في المخزون" });
    return;
  }
  const next = current - qty;
  await db.prepare("UPDATE inventory_products SET stock_pieces = ? WHERE id = ? AND user_id = ?").run(next, productId, userId);
  res.json({ ok: true, previous: current, next });
});

app.delete("/api/inventory/production-requests/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const requestId = paramString(req.params.id);
  const r = await db
    .prepare("DELETE FROM production_requests WHERE id = ? AND user_id = ?")
    .run(requestId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "طلب الإنتاج غير موجود" });
    return;
  }
  // Also delete related logistics queue items
  await db.prepare("DELETE FROM logistics_queue WHERE production_request_id = ? AND user_id = ?")
    .run(requestId, userId);
  res.json({ ok: true });
});

app.post("/api/inventory/production-requests/batch-delete", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as { ids?: string[] };
  const ids = Array.isArray(b.ids) ? b.ids.map(String).filter(Boolean) : [];
  if (!ids.length) {
    res.status(400).json({ error: "قائمة المعرفات فارغة" });
    return;
  }
  const placeholders = ids.map(() => "?").join(",");
  const r = await db
    .prepare(`DELETE FROM production_requests WHERE id IN (${placeholders}) AND user_id = ?`)
    .run(...ids, userId);
  // Also delete related logistics queue items
  await db.prepare(`DELETE FROM logistics_queue WHERE production_request_id IN (${placeholders}) AND user_id = ?`)
    .run(...ids, userId);
  res.json({ ok: true, deleted: r.changes });
});

app.delete("/api/inventory/logistics-queue/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const logisticsId = paramString(req.params.id);
  const r = await db
    .prepare("DELETE FROM logistics_queue WHERE id = ? AND user_id = ?")
    .run(logisticsId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "عنصر اللوجستيك غير موجود" });
    return;
  }
  res.json({ ok: true });
});

// Inventory Activity Logs API - Server-side storage with user isolation
app.get("/api/inventory/activity-logs", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const { shiftId, date } = req.query;
  let query = "SELECT * FROM inventory_activity_logs WHERE user_id = ?";
  const params: any[] = [userId];
  
  if (shiftId) {
    query += " AND shift_id = ?";
    params.push(String(shiftId));
  }
  if (date) {
    query += " AND date = ?";
    params.push(String(date));
  }
  
  query += " ORDER BY timestamp DESC LIMIT 200";
  
  const rows = await db.prepare(query).all(...params);
  res.json({ logs: rows });
});

app.post("/api/inventory/activity-logs", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const { 
    timestamp, date, time, shift_id, shift_name, 
    action_type, product_id, product_name, quantity, notes 
  } = req.body;
  
  if (!timestamp || !date || !time || !shift_id || !shift_name || !action_type) {
    res.status(400).json({ error: "Missing required fields" });
    return;
  }
  
  const id = randomUUID();
  await db.prepare(
    `INSERT INTO inventory_activity_logs (id, user_id, timestamp, date, time, shift_id, shift_name, action_type, product_id, product_name, quantity, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`
  ).run(id, userId, String(timestamp), String(date), String(time), String(shift_id), String(shift_name), String(action_type), product_id || null, product_name || null, quantity || null, notes || null);
  
  res.json({ id, message: "Activity log created successfully" });
});

app.delete("/api/inventory/activity-logs/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const logId = paramString(req.params.id);
  const r = await db
    .prepare("DELETE FROM inventory_activity_logs WHERE id = ? AND user_id = ?")
    .run(logId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "Activity log not found" });
    return;
  }
  res.json({ ok: true });
});

// Exported Documents API - Server-side storage with user isolation
app.get("/api/exported-documents", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { kind } = req.query;

    // Check if table exists (PostgreSQL syntax)
    const tableCheck = await db.prepare(
      `SELECT table_name FROM information_schema.tables WHERE table_name = 'exported_documents'`
    ).get();

    if (!tableCheck) {
      // Create table if it doesn't exist
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS exported_documents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          document_kind TEXT NOT NULL,
          title TEXT NOT NULL,
          filename TEXT NOT NULL,
          file_size INTEGER,
          export_timestamp TEXT NOT NULL,
          metadata TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `).run();
    }

    let query = "SELECT * FROM exported_documents WHERE user_id = ?";
    const params: any[] = [userId];

    if (kind) {
      query += " AND document_kind = ?";
      params.push(String(kind));
    }

    query += " ORDER BY export_timestamp DESC LIMIT 100";

    const rows = await db.prepare(query).all(...params);
    res.json({ documents: rows });
  } catch (error) {
    console.error("[Server] Error listing exported documents:", error);
    res.status(500).json({ error: "Failed to list exported documents" });
  }
});

app.post("/api/exported-documents", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const { document_kind, title, filename, file_size, export_timestamp, metadata } = req.body;

    if (!document_kind || !title || !filename || !export_timestamp) {
      res.status(400).json({ error: "Missing required fields: document_kind, title, filename, export_timestamp" });
      return;
    }

    // Ensure table exists
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS exported_documents (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        document_kind TEXT NOT NULL,
        title TEXT NOT NULL,
        filename TEXT NOT NULL,
        file_size INTEGER,
        export_timestamp TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    const id = randomUUID();
    await db.prepare(
      `INSERT INTO exported_documents (id, user_id, document_kind, title, filename, file_size, export_timestamp, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`
    ).run(id, userId, String(document_kind), String(title), String(filename), file_size || null, String(export_timestamp), metadata ? JSON.stringify(metadata) : '{}');

    res.json({ id, message: "Exported document recorded successfully" });
  } catch (error) {
    console.error("[Server] Error saving exported document:", error);
    res.status(500).json({ error: "Failed to save exported document" });
  }
});

app.delete("/api/exported-documents/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const docId = paramString(req.params.id);
  const r = await db
    .prepare("DELETE FROM exported_documents WHERE id = ? AND user_id = ?")
    .run(docId, userId);
  if (r.changes === 0) {
    res.status(404).json({ error: "Exported document not found" });
    return;
  }
  res.json({ ok: true });
});

app.post("/api/inventory/logistics-queue/batch-delete", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  if (!(await moduleAllowed(userId, "inventory"))) {
    res.status(403).json({ error: "القسم غير مفعّل" });
    return;
  }
  const b = req.body as { ids?: string[] };
  const ids = Array.isArray(b.ids) ? b.ids.map(String).filter(Boolean) : [];
  if (!ids.length) {
    res.status(400).json({ error: "قائمة المعرفات فارغة" });
    return;
  }
  const placeholders = ids.map(() => "?").join(",");
  const r = await db
    .prepare(`DELETE FROM logistics_queue WHERE id IN (${placeholders}) AND user_id = ?`)
    .run(...ids, userId);
  res.json({ ok: true, deleted: r.changes });
});

registerTlErpRoutes(app, authMiddleware, moduleAllowed, { uploadTl, tlUploadRoot });
registerBase44StudioRoutes(app, { authMiddleware, uploadDir, aiGenerateAllowed });
registerBackendServices(app, authMiddleware);
registerDeliveryHubRoutes(app, authMiddleware);
registerPosAgentRoutes(app, authMiddleware);
// GPS routes disabled for egress reduction - endpoints return 204 without DB queries
app.use("/api/gps", gpsRoutes);
app.use("/api/cloudinary", cloudinaryRouter);
app.use("/api/inventory", inventoryRoutes);

// ============================================================
// ADVANCED INVENTORY MIGRATION
// ============================================================
async function migrateAdvancedInventory() {
  try {
    console.log("[Migration] Creating Advanced Inventory tables...");
    const pool = getPool();
    
    // Create inventory_units table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_units (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        code TEXT UNIQUE NOT NULL,
        name_ar TEXT NOT NULL,
        name_en TEXT NOT NULL,
        name_fr TEXT NOT NULL,
        name_es TEXT NOT NULL,
        base_unit_id TEXT,
        conversion_factor DOUBLE PRECISION DEFAULT 1.0,
        tenant_id TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create inventory_ingredients table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_ingredients (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        barcode TEXT UNIQUE,
        unit_id TEXT NOT NULL,
        current_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
        min_stock_threshold DOUBLE PRECISION DEFAULT 0,
        max_stock_threshold DOUBLE PRECISION,
        cost_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
        supplier TEXT,
        location TEXT,
        category TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create inventory_recipes table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_recipes (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        description TEXT,
        serves INTEGER DEFAULT 1,
        total_cost DOUBLE PRECISION DEFAULT 0,
        preparation_time INTEGER,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create inventory_recipe_items table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_recipe_items (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        recipe_id TEXT NOT NULL,
        ingredient_id TEXT NOT NULL,
        quantity DOUBLE PRECISION NOT NULL,
        unit_id TEXT NOT NULL,
        optional INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create inventory_stock_movements table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_stock_movements (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id TEXT NOT NULL,
        ingredient_id TEXT NOT NULL,
        movement_type TEXT NOT NULL,
        quantity DOUBLE PRECISION NOT NULL,
        unit_id TEXT NOT NULL,
        reference_type TEXT,
        reference_id TEXT,
        reason TEXT,
        previous_stock DOUBLE PRECISION,
        new_stock DOUBLE PRECISION,
        performed_by TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create inventory_stock_alerts table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_stock_alerts (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id TEXT NOT NULL,
        ingredient_id TEXT NOT NULL,
        alert_type TEXT NOT NULL,
        current_stock DOUBLE PRECISION,
        threshold DOUBLE PRECISION,
        is_resolved INTEGER DEFAULT 0,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Insert default units
    const existingUnits = await pool.query("SELECT COUNT(*) as count FROM inventory_units");
    if (parseInt(existingUnits.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO inventory_units (code, name_ar, name_en, name_fr, name_es, tenant_id) VALUES
        ('unit', 'وحدة', 'Unit', 'Unité', 'Unidad', 'default'),
        ('kg', 'كيلوجرام', 'Kilogram', 'Kilogramme', 'Kilogramo', 'default'),
        ('g', 'غرام', 'Gram', 'Gramme', 'Gramo', 'default'),
        ('L', 'لتر', 'Liter', 'Litre', 'Litro', 'default'),
        ('ml', 'مليلتر', 'Milliliter', 'Millilitre', 'Mililitro', 'default'),
        ('lb', 'رطل', 'Pound', 'Livre', 'Libra', 'default'),
        ('oz', 'أونصة', 'Ounce', 'Once', 'Onza', 'default')
      `);
    }
    
    console.log("[Migration] Advanced Inventory tables created successfully");
  } catch (error: any) {
    if (error.message.includes('already exists')) {
      console.log("[Migration] Advanced Inventory tables already exist");
    } else {
      console.error("[Migration] Error creating Advanced Inventory tables:", error);
    }
  }
}

async function migrateWeightGrams() {
  try {
    console.log("[Migration] Adding weight_grams column to inventory_products...");
    const pool = getPool();
    await pool.query(`
      ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS weight_grams DOUBLE PRECISION NOT NULL DEFAULT 0
    `);
    console.log("[Migration] weight_grams column added successfully");
  } catch (error: any) {
    if (error.message.includes('already exists') || error.message.includes('duplicate column')) {
      console.log("[Migration] weight_grams column already exists");
    } else {
      console.error("[Migration] Error adding weight_grams column:", error);
    }
  }
}

async function migrateStockGrams() {
  try {
    console.log("[Migration] Adding stock_grams column to inventory_products...");
    const pool = getPool();
    await pool.query(`
      ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS stock_grams DOUBLE PRECISION NOT NULL DEFAULT 0
    `);
    console.log("[Migration] stock_grams column added successfully");
    
    // Initialize stock_grams based on existing stock_pieces and weight_grams
    await pool.query(`
      UPDATE inventory_products 
      SET stock_grams = stock_pieces * COALESCE(weight_grams, 0)
      WHERE stock_grams = 0 AND stock_pieces > 0 AND weight_grams > 0
    `);
    console.log("[Migration] stock_grams initialized successfully");
  } catch (error: any) {
    if (error.message.includes('already exists') || error.message.includes('duplicate column')) {
      console.log("[Migration] stock_grams column already exists");
    } else {
      console.error("[Migration] Error adding stock_grams column:", error);
    }
  }
}

// Register contracts routes (tables are initialized during migrations)
app.use(contractsRoutes);

// NFC Business Cards routes
app.use(nfcRoutes);

/** TTS API endpoint - using browser Web Speech API (client-side only) */
app.post("/api/tts", async (_req, res) => {
  // TTS is now handled client-side using Web Speech API
  // This endpoint exists for compatibility but returns a message directing to client-side
  res.status(501).json({
    error: "TTS is handled client-side using Web Speech API",
    message: "Please use the browser's native speech synthesis instead of this endpoint"
  });
});

/** Media Library API - إدارة الفيديوهات والصور */
// Note: mediaUpload is reserved for future use
/*
const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (_req, file, cb) => {
    const allowedTypes = [
      // Images
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/svg+xml',
      // Videos
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-msvideo',
      'video/x-matroska'
    ];

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('نوع الملف غير مدعوم. يرجى رفع صور (PNG, JPG, WEBP) أو فيديوهات (MP4, WEBM)'));
    }
  }
});
*/

// جلب جميع الفيديوهات والصور
app.get("/api/media-library", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  try {
    const rows = await db.prepare(`
      SELECT * FROM media_library 
      WHERE user_id = ? 
      ORDER BY sort_order ASC, created_at DESC
    `).all(userId);
    res.json({ items: rows });
  } catch (error) {
    console.error("[api] Error fetching media library:", error);
    res.status(500).json({ error: "فشل في جلب المكتبة" });
  }
});

// جلب الفيديوهات العامة للعرض في صفحة الدخول (بدون تسجيل)
app.get("/api/media-library/public", async (_req, res) => {
  try {
    const rows = await db.prepare(`
      SELECT id, type, title, url, youtube_video_id, file_path, file_name, file_mime, sort_order
      FROM media_library 
      WHERE is_public = 1
      ORDER BY sort_order ASC, created_at DESC
      LIMIT 10
    `).all();
    res.json({ items: rows });
  } catch (error) {
    console.error("[api] Error fetching public media library:", error);
    res.status(500).json({ error: "فشل في جلب المكتبة العامة" });
  }
});

// إضافة عنصر جديد (YouTube أو رابط خارجي)
app.post("/api/media-library", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { type, title, url, youtube_video_id, is_public } = req.body as {
    type?: string;
    title?: string;
    url?: string;
    youtube_video_id?: string;
    is_public?: string;
  };

  if (!type || !title) {
    res.status(400).json({ error: "النوع والعنوان مطلوبان" });
    return;
  }

  if (type === "youtube" && !youtube_video_id) {
    res.status(400).json({ error: "معرف فيديو YouTube مطلوب" });
    return;
  }

  if (type === "external" && !url) {
    res.status(400).json({ error: "الرابط مطلوب" });
    return;
  }

  try {
    const id = randomUUID();
    const maxOrder = await db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) as max_order 
      FROM media_library 
      WHERE user_id = ?
    `).get(userId) as { max_order: number };
    
    const isPublic = is_public === "1" ? 1 : 0;
    
    await db.prepare(`
      INSERT INTO media_library (id, user_id, type, title, url, youtube_video_id, sort_order, is_public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, type, title, url || null, youtube_video_id || null, maxOrder.max_order + 1, isPublic);

    const item = await db.prepare(`
      SELECT * FROM media_library WHERE id = ?
    `).get(id);

    res.json({ item });
  } catch (error) {
    console.error("[api] Error adding media item:", error);
    res.status(500).json({ error: "فشل في إضافة العنصر" });
  }
});

// رفع ملف من الجهاز - Accepts metadata from client-side Supabase upload
app.post("/api/media-library", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { title, url, file_path, file_name, file_mime, is_public } = req.body as {
    title?: string;
    url?: string;
    file_path?: string;
    file_name?: string;
    file_mime?: string;
    is_public?: string;
  };

  console.log("[api] Media library create request:", {
    userId,
    title,
    url,
    file_path,
    file_name,
    file_mime,
    is_public
  });

  if (!title) {
    console.log("[api] Error: Title is required");
    res.status(400).json({ error: "العنوان مطلوب" });
    return;
  }

  if (!url) {
    console.log("[api] Error: URL is required");
    res.status(400).json({ error: "رابط الملف مطلوب" });
    return;
  }

  try {
    const id = randomUUID();

    const maxOrder = await db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) as max_order 
      FROM media_library 
      WHERE user_id = ?
    `).get(userId) as { max_order: number };

    const type = file_mime?.startsWith("video/") ? "video" : "image";
    const isPublic = is_public === "1" || is_public === undefined || is_public === null ? 1 : 0;

    console.log("[api] Inserting into database:", {
      id,
      userId,
      type,
      title,
      url,
      file_path,
      file_name,
      file_mime,
      isPublic
    });

    await db.prepare(`
      INSERT INTO media_library (id, user_id, type, title, url, file_path, file_name, file_mime, sort_order, is_public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, type, title, url, file_path, file_name, file_mime, maxOrder.max_order + 1, isPublic);

    const item = await db.prepare(`
      SELECT * FROM media_library WHERE id = ?
    `).get(id);

    console.log("[api] Create successful:", item);
    res.json({ item });
  } catch (error) {
    console.error("[api] Error creating media item:", error);
    res.status(500).json({ error: "فشل في إضافة العنصر" });
  }
});

// تعديل عنصر
app.put("/api/media-library/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const itemId = paramString(req.params.id);
  const { title, url, youtube_video_id, is_public } = req.body as {
    title?: string;
    url?: string;
    youtube_video_id?: string;
    is_public?: string;
  };

  try {
    const existing = await db.prepare(`
      SELECT * FROM media_library WHERE id = ? AND user_id = ?
    `).get(itemId, userId);

    if (!existing) {
      res.status(404).json({ error: "العنصر غير موجود" });
      return;
    }

    const isPublic = is_public === "1" ? 1 : 0;

    await db.prepare(`
      UPDATE media_library 
      SET title = COALESCE(?, title),
          url = COALESCE(?, url),
          youtube_video_id = COALESCE(?, youtube_video_id),
          is_public = COALESCE(?, is_public),
          updated_at = NOW()
      WHERE id = ? AND user_id = ?
    `).run(title || null, url || null, youtube_video_id || null, isPublic, itemId, userId);

    const item = await db.prepare(`
      SELECT * FROM media_library WHERE id = ?
    `).get(itemId);

    res.json({ item });
  } catch (error) {
    console.error("[api] Error updating media item:", error);
    res.status(500).json({ error: "فشل في تعديل العنصر" });
  }
});

// حذف عنصر
app.delete("/api/media-library/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const itemId = paramString(req.params.id);

  try {
    const existing = await db.prepare(`
      SELECT * FROM media_library WHERE id = ? AND user_id = ?
    `).get(itemId, userId);

    if (!existing) {
      res.status(404).json({ error: "العنصر غير موجود" });
      return;
    }

    // حذف الملف من القرص إذا كان موجوداً
    if (existing.file_path && fs.existsSync(existing.file_path as string)) {
      fs.unlinkSync(existing.file_path as string);
    }

    await db.prepare(`
      DELETE FROM media_library WHERE id = ? AND user_id = ?
    `).run(itemId, userId);

    res.json({ ok: true });
  } catch (error) {
    console.error("[api] Error deleting media item:", error);
    res.status(500).json({ error: "فشل في حذف العنصر" });
  }
});

// إعادة ترتيب العناصر
app.post("/api/media-library/reorder", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { items } = req.body as { items: { id: string; sort_order: number }[] };

  if (!Array.isArray(items)) {
    res.status(400).json({ error: "بيانات غير صحيحة" });
    return;
  }

  try {
    for (const item of items) {
      await db.prepare(`
        UPDATE media_library SET sort_order = ? WHERE id = ? AND user_id = ?
      `).run(item.sort_order, item.id, userId);
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("[api] Error reordering media items:", error);
    res.status(500).json({ error: "فشل في إعادة الترتيب" });
  }
});

/** Academy Media API - إدارة ملفات أكاديمية التدريب */
const academyUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (_req, file, cb) => {
    const allowedTypes = [
      // Images
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/svg+xml',
      // Videos
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-msvideo',
      'video/x-matroska'
    ];
    
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('نوع الملف غير مدعوم. يرجى رفع صور (PNG, JPG, WEBP) أو فيديوهات (MP4, WEBM)'));
    }
  }
});

// جلب ملفات الأكاديمية للمستخدم
app.get("/api/academy-media", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  try {
    const rows = await db.prepare(`
      SELECT * FROM academy_media
      WHERE user_id = ?
      ORDER BY sort_order ASC, created_at DESC
    `).all(userId);
    res.json({ items: rows });
  } catch (error) {
    console.error("[api] Error fetching academy media:", error);
    res.status(500).json({ error: "فشل في جلب ملفات الأكاديمية" });
  }
});

// إنشاء عنصر أكاديمية جديد (بعد الرفع المباشر إلى Supabase)
app.post("/api/academy-media", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { title, description, url, file_path, file_name, file_mime, type } = req.body;

  console.log("[api] Academy create request:", {
    userId,
    title,
    description,
    url,
    file_path,
    file_name,
    file_mime,
    type
  });

  try {
    const id = randomUUID();

    const maxOrder = await db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) as max_order
      FROM academy_media
      WHERE user_id = ?
    `).get(userId) as { max_order: number };

    await db.prepare(`
      INSERT INTO academy_media (id, user_id, type, title, description, url, file_path, file_name, file_mime, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, type || "image", title || null, description || null, url, file_path, file_name, file_mime, maxOrder.max_order + 1);

    const item = await db.prepare(`
      SELECT * FROM academy_media WHERE id = ?
    `).get(id);

    console.log("[api] Academy item created:", item);
    res.json({ item });
  } catch (error) {
    console.error("[api] Error creating academy media:", error);
    res.status(500).json({ error: "فشل في إنشاء العنصر" });
  }
});

// رفع ملف للأكاديمية
app.post("/api/academy-media/upload", authMiddleware, (req, res, next) => {
  academyUpload.single("file")(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: "حجم الملف كبير جداً. الحد الأقصى 100MB" });
      }
      return res.status(400).json({ error: `خطأ في رفع الملف: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message || "خطأ في رفع الملف" });
    }
    next();
  });
}, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { title, description } = req.body as { title?: string; description?: string };
  const file = req.file;

  console.log("[api] Academy upload request:", {
    userId,
    title,
    description,
    file: file ? { name: file.originalname, size: file.size, mimetype: file.mimetype } : null
  });

  if (!file) {
    console.log("[api] Academy upload error: File is required");
    res.status(400).json({ error: "الملف مطلوب" });
    return;
  }

  try {
    const id = randomUUID();
    const ext = path.extname(file.originalname) || "";
    const timestamp = Date.now();
    const randomSuffix = Math.round(Math.random() * 1E9);
    const safeFileName = `${timestamp}-${randomSuffix}${ext}`;
    
    // Upload to Supabase Storage (app-files bucket)
    const storagePath = `academy-media/${userId}/${safeFileName}`;
    console.log("[api] Uploading academy media to Supabase Storage:", storagePath);
    
    const publicUrl = await uploadFile(file.buffer, storagePath, file.mimetype);
    console.log("[api] Supabase upload successful:", publicUrl);

    const maxOrder = await db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) as max_order 
      FROM academy_media 
      WHERE user_id = ?
    `).get(userId) as { max_order: number };

    const type = file.mimetype.startsWith("video/") ? "video" : "image";

    console.log("[api] Inserting academy media into database:", {
      id,
      userId,
      type,
      title,
      description,
      storagePath,
      publicUrl
    });

    await db.prepare(`
      INSERT INTO academy_media (id, user_id, type, title, description, url, file_path, file_name, file_mime, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, type, title || null, description || null, publicUrl, storagePath, safeFileName, file.mimetype, maxOrder.max_order + 1);

    const item = await db.prepare(`
      SELECT * FROM academy_media WHERE id = ?
    `).get(id);

    console.log("[api] Academy upload successful:", item);
    res.json({ item });
  } catch (error) {
    console.error("[api] Error uploading academy file:", error);
    res.status(500).json({ error: "فشل في رفع الملف" });
  }
});

// حذف ملف من الأكاديمية
app.delete("/api/academy-media/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const itemId = paramString(req.params.id);

  try {
    const existing = await db.prepare(`
      SELECT * FROM academy_media WHERE id = ? AND user_id = ?
    `).get(itemId, userId);

    if (!existing) {
      res.status(404).json({ error: "العنصر غير موجود" });
      return;
    }

    // حذف الملف من القرص إذا كان موجوداً
    if (existing.file_path && fs.existsSync(existing.file_path as string)) {
      fs.unlinkSync(existing.file_path as string);
    }

    // حذف الصورة المصغرة إذا كانت موجودة
    if (existing.thumbnail_path && fs.existsSync(existing.thumbnail_path as string)) {
      fs.unlinkSync(existing.thumbnail_path as string);
    }

    await db.prepare(`
      DELETE FROM academy_media WHERE id = ? AND user_id = ?
    `).run(itemId, userId);

    res.json({ ok: true });
  } catch (error) {
    console.error("[api] Error deleting academy media item:", error);
    res.status(500).json({ error: "فشل في حذف العنصر" });
  }
});

// تحديث بيانات ملف في الأكاديمية
app.put("/api/academy-media/:id", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const itemId = paramString(req.params.id);
  const { title, description } = req.body as { title?: string; description?: string };

  try {
    const existing = await db.prepare(`
      SELECT * FROM academy_media WHERE id = ? AND user_id = ?
    `).get(itemId, userId);

    if (!existing) {
      res.status(404).json({ error: "العنصر غير موجود" });
      return;
    }

    await db.prepare(`
      UPDATE academy_media 
      SET title = ?, description = ?, updated_at = NOW()
      WHERE id = ? AND user_id = ?
    `).run(title || null, description || null, itemId, userId);

    const updated = await db.prepare(`
      SELECT * FROM academy_media WHERE id = ?
    `).get(itemId);

    res.json({ item: updated });
  } catch (error) {
    console.error("[api] Error updating academy media item:", error);
    res.status(500).json({ error: "فشل في تحديث العنصر" });
  }
});

// رفع فيديو للمنتج
app.post("/api/inventory/product-video", authMiddleware, (req, res, next) => {
  academyUpload.single("file")(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: "حجم الملف كبير جداً. الحد الأقصى 100MB" });
      }
      return res.status(400).json({ error: `خطأ في رفع الملف: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message || "خطأ في رفع الملف" });
    }
    next();
  });
}, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const file = req.file;

  console.log("[api] Product video upload request:", {
    userId,
    file: file ? { name: file.originalname, size: file.size, mimetype: file.mimetype } : null
  });

  if (!file) {
    console.log("[api] Product video upload error: File is required");
    res.status(400).json({ error: "الملف مطلوب" });
    return;
  }

  if (!file.mimetype.startsWith("video/")) {
    res.status(400).json({ error: "يجب أن يكون الملف فيديو" });
    return;
  }

  try {
    const ext = path.extname(file.originalname) || "";
    const timestamp = Date.now();
    const randomSuffix = Math.round(Math.random() * 1E9);
    const safeFileName = `${timestamp}-${randomSuffix}${ext}`;
    
    // Upload to Supabase Storage (app-files bucket)
    const storagePath = `product-videos/${userId}/${safeFileName}`;
    console.log("[api] Uploading product video to Supabase Storage:", storagePath);
    
    const publicUrl = await uploadFile(file.buffer, storagePath, file.mimetype);
    console.log("[api] Supabase upload successful:", publicUrl);

    console.log("[api] Product video upload successful:", {
      storagePath,
      publicUrl,
      fileName: safeFileName,
      mime: file.mimetype
    });

    res.json({ 
      video_url: publicUrl,
      video_file_path: storagePath,
      video_file_name: safeFileName,
      video_mime: file.mimetype
    });
  } catch (error) {
    console.error("[api] Error uploading product video:", error);
    res.status(500).json({ error: "فشل في رفع الملف" });
  }
});

// إعادة ترتيب ملفات الأكاديمية
app.post("/api/academy-media/reorder", authMiddleware, async (req, res) => {
  const userId = (req as express.Request & { userId: string }).userId;
  const { items } = req.body as { items: { id: string; sort_order: number }[] };

  if (!Array.isArray(items)) {
    res.status(400).json({ error: "بيانات غير صحيحة" });
    return;
  }

  try {
    for (const item of items) {
      await db.prepare(`
        UPDATE academy_media SET sort_order = ? WHERE id = ? AND user_id = ?
      `).run(item.sort_order, item.id, userId);
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("[api] Error reordering academy media items:", error);
    res.status(500).json({ error: "فشل في إعادة الترتيب" });
  }
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const errObj = err && typeof err === "object" ? (err as Record<string, unknown>) : null;
  const code = errObj && typeof errObj.code === "string" ? errObj.code : "";
  const msg = err instanceof Error ? err.message : String(err);
  const lowerMsg = msg.toLowerCase();

  if (
    code === "28P01" ||
    code === "28000" ||
    lowerMsg.includes("password authentication failed") ||
    lowerMsg.includes("no password supplied")
  ) {
    console.error("[api] database auth failed:", code || msg, req.method, req.path);
    res.status(503).json({
      error:
        "فشل الاتصال بقاعدة البيانات — تحقق من كلمة مرور Postgres في Supabase Settings → Database، وحدّث DATABASE_URL و DIRECT_URL في .env ثم أعد تشغيل npm run dev",
    });
    return;
  }

  if (code === "ENOTFOUND" || lowerMsg.includes("getaddrinfo") || lowerMsg.includes("not found")) {
    console.error("[api] database dns failed:", code || msg, req.method, req.path);
    res.status(503).json({
      error:
        "فشل حل اسم مضيف قاعدة البيانات — تأكد من DATABASE_URL أو DIRECT_URL وأن جهازك متصل بالإنترنت ثم أعد تشغيل npm run dev",
    });
    return;
  }

  if (code === "ETIMEDOUT" || code === "ECONNREFUSED" || msg.includes("timeout") || msg.includes("نتهت مهلة")) {
    console.error("[api] database unreachable:", code || msg, req.method, req.path);
    res.status(503).json({
      error:
        "قاعدة البيانات غير متاحة — تحقق من DATABASE_URL / DIRECT_URL، الشبكة، أو نفّذ: npm run db:schema",
    });
    return;
  }
  console.error("[api]", err);
  res.status(500).json({ error: "Internal Server Error" });
});

// ============================================================================
// Server-Sent Events (SSE) for Realtime Sync
// ============================================================================

// SSE endpoint for realtime updates
app.get("/api/events", async (req, res) => {
  // Get token from Authorization header or query parameter
  const authHeader = req.headers.authorization;
  const queryToken = req.query.token as string;
  const token = authHeader?.replace("Bearer ", "") || queryToken;

  if (!token) {
    res.status(401).json({ error: "No token provided" });
    return;
  }

  // Verify token and get userId - support both JWT and POS Agent tokens
  let userId: string;
  try {
    // First try JWT token (for regular users)
    const decoded = verifyToken(token);
    if (decoded) {
      userId = decoded.sub;
    } else {
      // If JWT fails, try POS Agent token (for field agents)
      const posTokenData = await db.prepare(
        `SELECT user_id FROM pos_agent_tokens WHERE token = ? AND is_active = 1`
      ).get(token);
      if (!posTokenData) {
        res.status(401).json({ error: "Invalid token" });
        return;
      }
      userId = (posTokenData as { user_id: string }).user_id;
    }
  } catch (error) {
    // If JWT verification fails, try POS Agent token
    try {
      const posTokenData = await db.prepare(
        `SELECT user_id FROM pos_agent_tokens WHERE token = ? AND is_active = 1`
      ).get(token);
      if (!posTokenData) {
        console.error("[SSE] Invalid token:", error);
        res.status(401).json({ error: "Invalid token" });
        return;
      }
      userId = (posTokenData as { user_id: string }).user_id;
    } catch (dbError) {
      console.error("[SSE] Invalid token:", error);
      res.status(401).json({ error: "Invalid token" });
      return;
    }
  }

  // Set SSE headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("X-Accel-Buffering", "no"); // Disable nginx buffering

  const DEBUG_LOGS = process.env.DEBUG_LOGS === 'true';
  if (DEBUG_LOGS) console.log(`[SSE] Client connected for user: ${userId}`);

  // Send initial connection message
  res.write(`data: ${JSON.stringify({ type: "connected", userId })}\n\n`);

  // Send keep-alive heartbeat every 30 seconds to prevent connection timeout
  const heartbeatInterval = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch (error) {
      console.error(`[SSE] Heartbeat failed for user ${userId}:`, error);
      clearInterval(heartbeatInterval);
    }
  }, 30000);

  // Listen for database changes
  const onChange = async (data: any) => {
    // Only send if the change is for this user's tenant or for a store they own
    if (DEBUG_LOGS) {
      console.log(`[SSE] onChange called for user ${userId}, data:`, data);
      console.log(`[SSE] Checking userId match: data.userId=${data.userId}, userId=${userId}`);
    }

    // Check if event is for this user directly
    const isForUser = data.userId === userId || !data.userId;

    // Check if event is for a store owned by this user (for delivery hub)
    let isForStore = false;
    if (data.storeId && !isForUser) {
      // Check if user owns this store
      try {
        const store = await db.prepare(`SELECT user_id FROM delivery_hub_stores WHERE id = ?`).get(data.storeId);
        if (store && store.user_id === userId) {
          isForStore = true;
        }
      } catch (err) {
        // On error, skip store events to be safe
        console.error(`[SSE] Error checking store ownership for ${data.storeId}:`, err);
      }
    }

    if (isForUser || isForStore) {
      if (DEBUG_LOGS) console.log(`[SSE] Sending event to user ${userId}:`, data);
      try {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        if (DEBUG_LOGS) console.log(`[SSE] Event sent successfully to user ${userId}`);
      } catch (error) {
        console.error(`[SSE] Failed to write to response for user ${userId}:`, error);
      }
    } else {
      if (DEBUG_LOGS) console.log(`[SSE] Skipping event - userId mismatch: data.userId=${data.userId}, expected=${userId}`);
    }
  };

  eventEmitter.on("db_change", onChange);
  if (DEBUG_LOGS) console.log(`[SSE] Registered listener for user ${userId}, total listeners:`, eventEmitter.listenerCount("db_change"));

  // Cleanup on client disconnect
  req.on("close", () => {
    if (DEBUG_LOGS) console.log(`[SSE] Client disconnected for user: ${userId}`);
    eventEmitter.off("db_change", onChange);
    clearInterval(heartbeatInterval);
  });
});

const PORT = Number(process.env.PORT || 3000);

// Health check route for Render and general monitoring
app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Run migrations on startup (for local and Render)
(async () => {
  try {
    // Only run schema init if explicitly enabled or on first run
    const runSchemaInit = process.env.RUN_STARTUP_MIGRATIONS === 'true' || process.env.NODE_ENV === 'development';
    
    if (runSchemaInit) {
      await initDatabase();
    } else {
      console.log("[Startup] Skipping schema init (set RUN_STARTUP_MIGRATIONS=true to enable)");
    }
    
    // Only run migrations if explicitly enabled or on first run
    const runMigrations = process.env.RUN_STARTUP_MIGRATIONS === 'true' || process.env.NODE_ENV === 'development';
    
    if (runMigrations) {
      console.log("[Startup] Running startup migrations...");
      await migrateDeliveryHubStockFields();
      await migrateDeliveryHubStoreFields();
      await migratePosAgentCheckFields();
      await migrateInventoryUpdatedAt();
      await migrateAutoRealEstateDateFields();
      await migrateGpsAndRelatedTables();
      await migrateDeliveryHubOrderFields();
      await initializeLoyaltyPoints();
      await initContractsTables(); // Initialize contracts tables
      await runPostSchemaMigrations(); // Run post-schema migrations (delivery_hub_stores, inventory_products, etc.)
      // await initializeSupabaseStorage(); // Disabled to avoid Supabase egress quota - using Cloudinary instead
      await migrateAdvancedInventory(); // Initialize Advanced Inventory tables
      await migrateWeightGrams(); // Add weight_grams column
      await migrateStockGrams(); // Add stock_grams column for gram-based inventory
      console.log("[Startup] Migrations completed");
    } else {
      console.log("[Startup] Skipping startup migrations (set RUN_STARTUP_MIGRATIONS=true to enable)");
    }

    // Listen on PORT with 0.0.0.0 for Render
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Smart Al-Idara Pro API http://0.0.0.0:${PORT}`);
    });
  } catch (error) {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  }
})();
