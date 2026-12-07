import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PoolClient, PoolConfig } from "pg";
import { Pool } from "pg";

/** يقلّل ETIMEDOUT مع موزّعي Supabase عندما يفضّل النظام IPv6 ومساره غير مستقر */
if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** يتطلبه اتصال Node/pg مع Supabase/Neon Pooler في كثير من البيئات */
export function normalizeDatabaseConnectionString(raw: string): string {
  const u = raw.trim();
  if (!u) return u;
  const lower = u.toLowerCase();
  const looksSupabase =
    lower.includes("supabase.co") ||
    lower.includes("supabase.com") ||
    lower.includes("pooler.supabase");
  const looksNeon =
    lower.includes("neon.tech") ||
    lower.includes("pooler.neon");
  if (!looksSupabase && !looksNeon) return u;
  if (/sslmode=/i.test(u)) return u;
  // Use require for stable SSL connection with both Supabase and Neon
  return `${u}${u.includes("?") ? "&" : "?"}sslmode=require`;
}

function requireDatabaseUrl(): string {
  const raw = process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim() || "";
  const u = normalizeDatabaseConnectionString(raw);
  if (!u) {
    throw new Error(
      "DATABASE_URL أو DIRECT_URL مفقود. أضفوهما في .env أو Vercel (مثال: postgres://user:pass@host:5432/dbname)"
    );
  }
  return u;
}

let poolInstance: Pool | null = null;

type PoolConfigWithPrepare = PoolConfig & { prepareThreshold?: number };

function poolMaxForUrl(connectionString: string, isPooled: boolean): number {
  let max = Math.min(20, Math.max(1, Number(process.env.PG_POOL_MAX ?? 10) || 10));
  const lower = connectionString.toLowerCase();
  try {
    const qm = connectionString.indexOf("?");
    if (qm >= 0) {
      const params = new URLSearchParams(connectionString.slice(qm + 1));
      const cl = params.get("connection_limit");
      if (cl) {
        const n = parseInt(cl, 10);
        if (Number.isFinite(n) && n >= 1) max = Math.min(max, n);
      }
    }
  } catch {
    /* ignore */
  }
  // For pooled connections (Supabase/Neon), keep it lower to avoid overload
  if (isPooled && !/connection_limit=/i.test(lower)) {
    max = Math.min(max, 10);
  }
  return max;
}

/** يزيل sslmode من الرابط عندما نمرّر `ssl` صريحاً لـ `pg` (يُجنّب SELF_SIGNED_CERT_IN_CHAIN مع Node 22+). */
function stripSslModeFromPostgresUrl(url: string): string {
  const q = url.indexOf("?");
  if (q < 0) return url;
  const base = url.slice(0, q);
  const qs = url.slice(q + 1);
  const params = qs.split("&").filter((p) => p.length > 0 && !/^sslmode=/i.test(p));
  if (params.length === 0) return base;
  return `${base}?${params.join("&")}`;
}

function buildPoolConfigForUrl(rawConnectionString: string): PoolConfigWithPrepare {
  const normalized = normalizeDatabaseConnectionString(rawConnectionString);
  const lower = normalized.toLowerCase();
  const isSupabase =
    lower.includes("supabase.com") || lower.includes("supabase.co") || lower.includes("pooler.supabase");
  const isNeon =
    lower.includes("neon.tech") || lower.includes("pooler.neon");
  const isPooled = isSupabase || isNeon;
  const connectionString = isPooled ? stripSslModeFromPostgresUrl(normalized) : normalized;
  const max = poolMaxForUrl(connectionString, isPooled);
  const connectionTimeoutMillis = Math.min(
    15000,
    Math.max(2000, Number(process.env.PG_CONNECTION_TIMEOUT_MS ?? 10000) || 10000)
  );
  const base: PoolConfigWithPrepare = {
    connectionString,
    max,
    connectionTimeoutMillis,
    idleTimeoutMillis: 30000, // Balanced timeout for stability and performance
    /** Supabase/Neon pooler TLS — تجنّب أخطاء الشهادة الذاتية مع rejectUnauthorized: false */
    ssl: isPooled ? { rejectUnauthorized: false } : undefined,
  };
  // Let pg handle prepareThreshold automatically for better performance
  return base;
}

function requireInitDatabaseUrl(): string {
  const direct = process.env.DIRECT_URL?.trim();
  if (direct) return normalizeDatabaseConnectionString(direct);
  return requireDatabaseUrl();
}

function buildPoolConfig(): PoolConfigWithPrepare {
  return buildPoolConfigForUrl(requireDatabaseUrl());
}

export function getPool(): Pool {
  if (!poolInstance) {
    const config = buildPoolConfig();
    poolInstance = new Pool(config);
    
    // Handle pool errors to prevent server crashes
    poolInstance.on('error', (err) => {
      console.error('[DB Pool] Unexpected error on idle client:', err);
      // Don't throw - let the application handle errors per-query
    });
  }
  return poolInstance;
}

let initPromise: Promise<void> | null = null;

function isTransientDbError(e: unknown): boolean {
  const err = e && typeof e === "object" ? (e as Record<string, unknown>) : null;
  const code = err && typeof err.code === "string" ? err.code : "";
  const msg = (e instanceof Error ? e.message : String(e)).toLowerCase();
  return (
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "57P01" || // admin shutdown
    code === "57P02" || // crash shutdown
    code === "57P03" || // cannot connect now
    msg.includes("timeout") ||
    msg.includes("connection terminated") ||
    msg.includes("connection closed") ||
    msg.includes("terminating connection due to administrator command")
  );
}

/** ينفّذ schema.sql — يفضّل DIRECT_URL (منفذ 5432) لأن PgBouncer 6543 قد يقيّد بعض أوامر DDL الكبيرة. */
export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const schemaPath = path.join(__dirname, "schema.sql");
      const sql = fs.readFileSync(schemaPath, "utf8");
      const conn = requireInitDatabaseUrl();
      const cfg = buildPoolConfigForUrl(conn);
      const maxAttempts = Math.max(1, Number(process.env.PG_INIT_RETRIES ?? 3) || 3);
      let lastErr: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const initPool = new Pool({ ...cfg, max: 1 });
        try {
          await initPool.query(sql);

          // Add social media fields to delivery_hub_stores if they don't exist
          try {
            await initPool.query(`
              ALTER TABLE public.delivery_hub_stores
              ADD COLUMN IF NOT EXISTS facebook_url TEXT,
              ADD COLUMN IF NOT EXISTS instagram_url TEXT,
              ADD COLUMN IF NOT EXISTS tiktok_url TEXT,
              ADD COLUMN IF NOT EXISTS youtube_url TEXT
            `);
            console.log("[db] Added social media fields to delivery_hub_stores");
          } catch (alterErr) {
            // If the table doesn't exist or other error, log but don't fail
            console.warn("[db] Could not add social media fields (table may not exist yet):", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add custom_domain field to delivery_hub_stores if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.delivery_hub_stores
              ADD COLUMN IF NOT EXISTS custom_domain TEXT UNIQUE
            `);
            console.log("[db] Added custom_domain field to delivery_hub_stores");
          } catch (alterErr) {
            console.warn("[db] Could not add custom_domain field:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add categories field to delivery_hub_stores if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.delivery_hub_stores
              ADD COLUMN IF NOT EXISTS categories TEXT
            `);
            console.log("[db] Added categories field to delivery_hub_stores");
          } catch (alterErr) {
            console.warn("[db] Could not add categories field:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add can_access_contracts to permissions table if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.permissions
              ADD COLUMN IF NOT EXISTS can_access_contracts BOOLEAN DEFAULT false
            `);
            console.log("[db] Added can_access_contracts field to permissions");
          } catch (alterErr) {
            console.warn("[db] Could not add can_access_contracts field:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add logo_url column to contract_templates table if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.contract_templates
              ADD COLUMN IF NOT EXISTS logo_url TEXT
            `);
            console.log("[db] Added logo_url field to contract_templates");
          } catch (alterErr) {
            console.warn("[db] Could not add logo_url field to contract_templates:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add logo_url column to contracts table if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.contracts
              ADD COLUMN IF NOT EXISTS logo_url TEXT
            `);
            console.log("[db] Added logo_url field to contracts");
          } catch (alterErr) {
            console.warn("[db] Could not add logo_url field to contracts:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Create delivery_hub_owners table if it doesn't exist
          try {
            await initPool.query(`
              CREATE TABLE IF NOT EXISTS public.delivery_hub_owners (
                app_user_id TEXT PRIMARY KEY,
                owner_id TEXT UNIQUE NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
              );
              CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_hub_owners_owner ON public.delivery_hub_owners(owner_id);
              ALTER TABLE public.delivery_hub_owners ENABLE ROW LEVEL SECURITY;
            `);
            console.log("[db] Created delivery_hub_owners table");
          } catch (ownersErr) {
            console.warn("[db] Could not create delivery_hub_owners table:", ownersErr instanceof Error ? ownersErr.message : ownersErr);
          }

          // Create demo store for public access if it doesn't exist
          let demoStoreId: string | null = null;
          try {
            // First, try to get existing demo store
            const existingStoreResult = await initPool.query(`
              SELECT id FROM public.delivery_hub_stores WHERE slug = 'demo-store' LIMIT 1
            `);
            if (existingStoreResult.rows.length > 0) {
              demoStoreId = existingStoreResult.rows[0].id;
              console.log("[db] Found existing demo store:", demoStoreId);
            } else {
              // Create new demo store
              const insertResult = await initPool.query(`
                INSERT INTO public.delivery_hub_stores (id, user_id, name, slug, tagline, theme, banner_url, is_active)
                VALUES (
                  '00000000-0000-0000-0000-000000000001',
                  '00000000-0000-0000-0000-000000000001',
                  'متجر التميز والسرعة',
                  'demo-store',
                  'أسرع توصيل بأفضل جودة 🚀',
                  'neon-modern',
                  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1600&q=60',
                  1
                )
                ON CONFLICT (slug) DO NOTHING
                RETURNING id
              `);
              if (insertResult.rows.length > 0) {
                demoStoreId = insertResult.rows[0].id;
                console.log("[db] Created demo store:", demoStoreId);
              }
            }
          } catch (demoStoreErr) {
            console.warn("[db] Could not create demo store:", demoStoreErr instanceof Error ? demoStoreErr.message : demoStoreErr);
          }

          // Add updated_at column to inventory_products if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.inventory_products
              ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
            `);
            console.log("[db] Added updated_at column to inventory_products");
          } catch (alterErr) {
            console.warn("[db] Could not add updated_at column to inventory_products:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Add image_url column to inventory_products if it doesn't exist
          try {
            await initPool.query(`
              ALTER TABLE public.inventory_products
              ADD COLUMN IF NOT EXISTS image_url TEXT
            `);
            console.log("[db] Added image_url column to inventory_products");
          } catch (alterErr) {
            console.warn("[db] Could not add image_url column to inventory_products:", alterErr instanceof Error ? alterErr.message : alterErr);
          }

          // Create function and trigger for updated_at on inventory_products
          try {
            await initPool.query(`
              CREATE OR REPLACE FUNCTION update_inventory_products_updated_at()
              RETURNS TRIGGER AS $$
              BEGIN
                NEW.updated_at = NOW();
                RETURN NEW;
              END;
              $$ LANGUAGE plpgsql
            `);
            await initPool.query(`
              DROP TRIGGER IF EXISTS trigger_update_inventory_products_updated_at ON public.inventory_products
            `);
            await initPool.query(`
              CREATE TRIGGER trigger_update_inventory_products_updated_at
                BEFORE UPDATE ON public.inventory_products
                FOR EACH ROW
                EXECUTE FUNCTION update_inventory_products_updated_at()
            `);
            console.log("[db] Created updated_at trigger for inventory_products");
          } catch (triggerErr) {
            console.warn("[db] Could not create updated_at trigger for inventory_products:", triggerErr instanceof Error ? triggerErr.message : triggerErr);
          }

          // Create shift_reports table if it doesn't exist
          try {
            const createShiftReportsTableSql = `
              CREATE TABLE IF NOT EXISTS public.shift_reports (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                shift_date DATE NOT NULL,
                shift_group TEXT NOT NULL,
                start_time TIMESTAMPTZ,
                end_time TIMESTAMPTZ,
                shift_description TEXT,
                customer_name TEXT,
                customer_number TEXT,
                week TEXT,
                operations_log JSONB DEFAULT '[]'::jsonb,
                sales_count INTEGER DEFAULT 0,
                stock_add_count INTEGER DEFAULT 0,
                stock_edit_count INTEGER DEFAULT 0,
                total_operations INTEGER DEFAULT 0,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
              );
              CREATE INDEX IF NOT EXISTS idx_shift_reports_user_date ON public.shift_reports(user_id, shift_date);
              CREATE INDEX IF NOT EXISTS idx_shift_reports_date_group ON public.shift_reports(shift_date, shift_group);
            `;
            await initPool.query(createShiftReportsTableSql);
            console.log("[db] Created shift_reports table");
          } catch (shiftReportsErr) {
            console.warn("[db] Could not create shift_reports table:", shiftReportsErr instanceof Error ? shiftReportsErr.message : shiftReportsErr);
          }

          // Create demo products for demo store if they don't exist (check first to avoid unnecessary writes)
          if (demoStoreId) {
            try {
              const existingDemoProducts = await initPool.query(
                "SELECT COUNT(*) as count FROM delivery_hub_products WHERE store_id = $1",
                [demoStoreId]
              );
              const count = Number(existingDemoProducts.rows[0]?.count || 0);
              
              if (count === 0) {
                const insertDemoProductsSql = `
                  INSERT INTO public.delivery_hub_products (id, store_id, title, category, description, price, original_price, image_url, in_stock, sort_order, stock_quantity, low_stock_threshold)
                  VALUES 
                    (
                      '00000000-0000-0000-0000-000000000002',
                      $1,
                      'برجر لحم مشوي فاخر',
                      'أطباق رئيسية',
                      'برجر لحم طازج مع جبنة وصلصة خاصة',
                      45,
                      60,
                      'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=60',
                      true,
                      0,
                      50,
                      5
                    ),
                    (
                      '00000000-0000-0000-0000-000000000003',
                      $1,
                      'بيتزا مارغريتا',
                      'بيتزا',
                      'عجينة رقيقة مع جبنة موزاريلا وصلصة طماطم طازجة',
                      65,
                      null,
                      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=60',
                      true,
                      1,
                      30,
                      5
                    ),
                    (
                      '00000000-0000-0000-0000-000000000004',
                      $1,
                      'عصير طبيعي مثلج',
                      'مشروبات',
                      'عصير فواكه طازج بدون سكر مضاف',
                      20,
                      25,
                      'https://images.unsplash.com/photo-1571091718767-18b5b1457add?auto=format&fit=crop&w=800&q=60',
                      true,
                      2,
                      100,
                      10
                    )
                  ON CONFLICT (id) DO NOTHING
                `;
                await initPool.query(insertDemoProductsSql, [demoStoreId]);
                console.log("[db] Created demo products");
              } else {
                console.log("[db] Demo products already exist, skipping creation");
              }
            } catch (demoProductsErr) {
              console.warn("[db] Could not create demo products:", demoProductsErr instanceof Error ? demoProductsErr.message : demoProductsErr);
            }

          // Add recipe_id column to delivery_hub_products for inventory integration
          try {
            await initPool.query(`
              DO $$
              BEGIN
                IF NOT EXISTS (
                  SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'delivery_hub_products'
                  AND column_name = 'recipe_id'
                ) THEN
                  ALTER TABLE public.delivery_hub_products
                  ADD COLUMN recipe_id TEXT REFERENCES inventory_recipes(id) ON DELETE SET NULL;

                  CREATE INDEX IF NOT EXISTS idx_delivery_hub_products_recipe
                  ON public.delivery_hub_products(recipe_id);

                  RAISE NOTICE 'recipe_id column added to delivery_hub_products';
                ELSE
                  RAISE NOTICE 'recipe_id column already exists in delivery_hub_products';
                END IF;
              END $$
            `);
            console.log("[db] Added recipe_id column to delivery_hub_products");
          } catch (recipeIdErr) {
            console.warn("[db] Could not add recipe_id column:", recipeIdErr instanceof Error ? recipeIdErr.message : recipeIdErr);
          }

          // Add commission fields to vendor_stores for flexible commission system
          try {
            await initPool.query(`
              DO $$
              BEGIN
                IF NOT EXISTS (
                  SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'vendor_stores'
                  AND column_name = 'commission_type'
                ) THEN
                  ALTER TABLE public.vendor_stores
                  ADD COLUMN commission_type TEXT DEFAULT 'percentage',
                  ADD COLUMN commission_fixed_amount DOUBLE PRECISION DEFAULT 0,
                  ADD COLUMN per_unit_commission DOUBLE PRECISION DEFAULT 0,
                  ADD COLUMN platform_earnings DOUBLE PRECISION DEFAULT 0,
                  ADD COLUMN store_earnings DOUBLE PRECISION DEFAULT 0,
                  ADD COLUMN delivery_hub_store_id TEXT;

                  RAISE NOTICE 'Commission fields added to vendor_stores';
                ELSE
                  RAISE NOTICE 'Commission fields already exist in vendor_stores';
                END IF;
              END $$
            `);
            console.log("[db] Added commission fields to vendor_stores");
          } catch (commissionErr) {
            console.warn("[db] Could not add commission fields:", commissionErr instanceof Error ? commissionErr.message : commissionErr);
          }
        }

          return;
        } catch (e) {
          lastErr = e;
          const retryable = isTransientDbError(e) && attempt < maxAttempts;
          console.error(
            `[db] initDatabase (schema) attempt ${attempt}/${maxAttempts} failed — check DIRECT_URL / DATABASE_URL, sslmode, and password from Supabase:`,
            e instanceof Error ? e.message : e
          );
          if (!retryable) break;
          await new Promise((r) => setTimeout(r, Math.min(8000, 1500 * attempt)));
        } finally {
          await initPool.end().catch(() => undefined);
        }
      }
      initPromise = null;
      throw lastErr;
    })();
  }
  try {
    await initPromise;
  } catch (e) {
    initPromise = null;
    throw e;
  }
}

/** يحوّل `?` إلى $1,$2,... لـ node-pg */
export function toPgParams(sql: string, params: unknown[]): { text: string; values: unknown[] } {
  let i = 0;
  const text = sql.replace(/\?/g, () => `$${++i}`);
  return { text, values: params };
}

export function prepare(sql: string) {
  return {
    async get<T extends Record<string, unknown> = Record<string, unknown>>(
      ...params: unknown[]
    ): Promise<T | undefined> {
      const { text, values } = toPgParams(sql, params);
      const r = await getPool().query<T>(text, values);
      return r.rows[0] as T | undefined;
    },
    async all<T extends Record<string, unknown> = Record<string, unknown>>(...params: unknown[]): Promise<T[]> {
      const { text, values } = toPgParams(sql, params);
      const r = await getPool().query<T>(text, values);
      return r.rows as T[];
    },
    async run(...params: unknown[]): Promise<{ changes: number }> {
      const { text, values } = toPgParams(sql, params);
      const r = await getPool().query(text, values);
      return { changes: r.rowCount ?? 0 };
    },
  };
}

/** نفس prepare لكن على اتصال معاملات (BEGIN … COMMIT). */
export function prepareWithClient(client: PoolClient, sql: string) {
  return {
    async get<T extends Record<string, unknown> = Record<string, unknown>>(
      ...params: unknown[]
    ): Promise<T | undefined> {
      const { text, values } = toPgParams(sql, params);
      const r = await client.query<T>(text, values);
      return r.rows[0] as T | undefined;
    },
    async all<T extends Record<string, unknown> = Record<string, unknown>>(...params: unknown[]): Promise<T[]> {
      const { text, values } = toPgParams(sql, params);
      const r = await client.query<T>(text, values);
      return r.rows as T[];
    },
    async run(...params: unknown[]): Promise<{ changes: number }> {
      const { text, values } = toPgParams(sql, params);
      const r = await client.query(text, values);
      return { changes: r.rowCount ?? 0 };
    },
  };
}

export async function exec(sql: string): Promise<void> {
  await getPool().query(sql);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}

/** واجهة موحّدة تشبه الاستخدام السابق: `await db.prepare(...).get()` */
export const db = {
  prepare,
  exec,
  withTransaction,
  prepareWithClient,
};
