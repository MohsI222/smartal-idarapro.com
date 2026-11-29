-- Advanced Inventory, BOM & Add-ons Module Migration
-- Supports simple products, composite products with recipes, precise units, and automatic stock deduction

-- ============================================================
-- 1. UNITS OF MEASUREMENT
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_units (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL, -- unit, kg, g, L, ml
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  name_es TEXT NOT NULL,
  base_unit_id TEXT REFERENCES inventory_units(id), -- For conversions (e.g., kg -> g)
  conversion_factor DOUBLE PRECISION DEFAULT 1.0, -- How many base units in this unit
  tenant_id TEXT NOT NULL, -- Multi-tenant support
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- 2. INGREDIENTS (Raw Materials)
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_ingredients (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL, -- Multi-tenant support
  name TEXT NOT NULL,
  barcode TEXT UNIQUE,
  unit_id TEXT NOT NULL REFERENCES inventory_units(id),
  current_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  min_stock_threshold DOUBLE PRECISION DEFAULT 0, -- Alert threshold
  max_stock_threshold DOUBLE PRECISION, -- Reorder point
  cost_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0, -- Cost tracking
  supplier TEXT,
  location TEXT, -- Storage location
  category TEXT, -- Category for organization
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_inventory_ingredients_tenant ON inventory_ingredients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_ingredients_barcode ON inventory_ingredients(barcode) WHERE barcode IS NOT NULL;

-- ============================================================
-- 3. RECIPES (For Composite Products/Dishes)
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_recipes (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL, -- Reference to delivery_hub_products or other product table
  product_name TEXT NOT NULL,
  description TEXT,
  serves INTEGER DEFAULT 1, -- Number of servings this recipe makes
  total_cost DOUBLE PRECISION DEFAULT 0, -- Calculated cost per serving
  preparation_time INTEGER, -- Minutes
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_recipes_tenant ON inventory_recipes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_recipes_product ON inventory_recipes(product_id);

-- ============================================================
-- 4. RECIPE ITEMS (Ingredients in each recipe)
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_recipe_items (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id TEXT NOT NULL REFERENCES inventory_recipes(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES inventory_ingredients(id),
  quantity DOUBLE PRECISION NOT NULL, -- Amount of ingredient needed
  unit_id TEXT NOT NULL REFERENCES inventory_units(id),
  optional INTEGER DEFAULT 0, -- Whether this ingredient is optional
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_recipe_items_recipe ON inventory_recipe_items(recipe_id);
CREATE INDEX IF NOT EXISTS idx_inventory_recipe_items_ingredient ON inventory_recipe_items(ingredient_id);

-- ============================================================
-- 5. STOCK MOVEMENTS (Track all stock changes)
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_stock_movements (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL REFERENCES inventory_ingredients(id),
  movement_type TEXT NOT NULL, -- 'deduction', 'addition', 'adjustment', 'return'
  quantity DOUBLE PRECISION NOT NULL, -- Positive for additions, negative for deductions
  unit_id TEXT NOT NULL REFERENCES inventory_units(id),
  reference_type TEXT, -- 'order', 'purchase', 'manual', 'waste'
  reference_id TEXT, -- Order ID, purchase ID, etc.
  reason TEXT,
  previous_stock DOUBLE PRECISION,
  new_stock DOUBLE PRECISION,
  performed_by TEXT, -- User ID
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_stock_movements_tenant ON inventory_stock_movements(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_stock_movements_ingredient ON inventory_stock_movements(ingredient_id);
CREATE INDEX IF NOT EXISTS idx_inventory_stock_movements_created ON inventory_stock_movements(created_at DESC);

-- ============================================================
-- 6. STOCK ALERTS (Low stock notifications)
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_stock_alerts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL REFERENCES inventory_ingredients(id),
  alert_type TEXT NOT NULL, -- 'out_of_stock', 'low_stock', 'expired'
  current_stock DOUBLE PRECISION,
  threshold DOUBLE PRECISION,
  is_resolved INTEGER DEFAULT 0,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_stock_alerts_tenant ON inventory_stock_alerts(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_stock_alerts_resolved ON inventory_stock_alerts(is_resolved);

-- ============================================================
-- 7. INSERT DEFAULT UNITS
-- ============================================================
INSERT INTO inventory_units (code, name_ar, name_en, name_fr, name_es, base_unit_id, conversion_factor, tenant_id) VALUES
  ('unit', 'وحدة', 'Unit', 'Unité', 'Unidad', NULL, 1.0, 'default'),
  ('kg', 'كيلوجرام', 'Kilogram', 'Kilogramme', 'Kilogramo', NULL, 1.0, 'default'),
  ('g', 'غرام', 'Gram', 'Gramme', 'Gramo', (SELECT id FROM inventory_units WHERE code = 'kg' LIMIT 1), 0.001, 'default'),
  ('L', 'لتر', 'Liter', 'Litre', 'Litro', NULL, 1.0, 'default'),
  ('ml', 'مليلتر', 'Milliliter', 'Millilitre', 'Mililitro', (SELECT id FROM inventory_units WHERE code = 'L' LIMIT 1), 0.001, 'default'),
  ('lb', 'رطل', 'Pound', 'Livre', 'Libra', (SELECT id FROM inventory_units WHERE code = 'kg' LIMIT 1), 0.453592, 'default'),
  ('oz', 'أونصة', 'Ounce', 'Once', 'Onza', (SELECT id FROM inventory_units WHERE code = 'kg' LIMIT 1), 0.0283495, 'default')
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- 8. CREATE TRIGGER FOR UPDATED_AT
-- ============================================================
CREATE OR REPLACE FUNCTION update_inventory_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_inventory_ingredients_updated_at
  BEFORE UPDATE ON inventory_ingredients
  FOR EACH ROW
  EXECUTE FUNCTION update_inventory_updated_at();

CREATE TRIGGER trigger_inventory_recipes_updated_at
  BEFORE UPDATE ON inventory_recipes
  FOR EACH ROW
  EXECUTE FUNCTION update_inventory_updated_at();

-- ============================================================
-- 9. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================
ALTER TABLE inventory_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_recipe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_stock_alerts ENABLE ROW LEVEL SECURITY;

-- Users can only access their own tenant's data
CREATE POLICY "Users can view own tenant units" ON inventory_units
  FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can view own tenant ingredients" ON inventory_ingredients
  FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can insert own tenant ingredients" ON inventory_ingredients
  FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can update own tenant ingredients" ON inventory_ingredients
  FOR UPDATE USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can delete own tenant ingredients" ON inventory_ingredients
  FOR DELETE USING (tenant_id = current_setting('app.current_tenant_id', true));

-- Similar policies for other tables
CREATE POLICY "Users can view own tenant recipes" ON inventory_recipes
  FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can insert own tenant recipes" ON inventory_recipes
  FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can update own tenant recipes" ON inventory_recipes
  FOR UPDATE USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can delete own tenant recipes" ON inventory_recipes
  FOR DELETE USING (tenant_id = current_setting('app.current_tenant_id', true));

-- Recipe items follow recipe's tenant
CREATE POLICY "Users can view recipe items" ON inventory_recipe_items
  FOR SELECT USING (
    recipe_id IN (SELECT id FROM inventory_recipes WHERE tenant_id = current_setting('app.current_tenant_id', true))
  );

CREATE POLICY "Users can insert recipe items" ON inventory_recipe_items
  FOR INSERT WITH CHECK (
    recipe_id IN (SELECT id FROM inventory_recipes WHERE tenant_id = current_setting('app.current_tenant_id', true))
  );

CREATE POLICY "Users can update recipe items" ON inventory_recipe_items
  FOR UPDATE USING (
    recipe_id IN (SELECT id FROM inventory_recipes WHERE tenant_id = current_setting('app.current_tenant_id', true))
  );

CREATE POLICY "Users can delete recipe items" ON inventory_recipe_items
  FOR DELETE USING (
    recipe_id IN (SELECT id FROM inventory_recipes WHERE tenant_id = current_setting('app.current_tenant_id', true))
  );

-- Stock movements follow ingredient's tenant
CREATE POLICY "Users can view stock movements" ON inventory_stock_movements
  FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can insert stock movements" ON inventory_stock_movements
  FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- Stock alerts follow ingredient's tenant
CREATE POLICY "Users can view stock alerts" ON inventory_stock_alerts
  FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY "Users can update stock alerts" ON inventory_stock_alerts
  FOR UPDATE USING (tenant_id = current_setting('app.current_tenant_id', true));

-- Allow all users to view default units
CREATE POLICY "All users can view default units" ON inventory_units
  FOR SELECT USING (tenant_id = 'default');
