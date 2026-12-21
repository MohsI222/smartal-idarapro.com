// Advanced Inventory API Routes
import express from 'express';
import { Request, Response } from 'express';
import { db, getPool } from './db';
import { verifyToken } from './crypto';
import { cache, cacheKeys } from './cacheManager';
import type {
  InventoryIngredient,
  InventoryRecipe,
  InventoryStockMovement,
  InventoryStockAlert,
  InventoryUnit,
  CreateIngredientInput,
  UpdateIngredientInput,
  CreateRecipeInput,
  UpdateRecipeInput,
  StockMovementInput,
  InventoryDashboardStats,
  RecipeCostResult,
} from '../src/lib/inventory/types';

const router = express.Router();

// ============================================================
// MIGRATION: Fix barcode unique constraint to be tenant-aware
// ============================================================
let barcodeMigrationRun = false;
async function ensureBarcodeConstraint() {
  if (barcodeMigrationRun) return;
  
  try {
    const pool = getPool();
    // Check if the old constraint exists
    const constraintCheck = await pool.query(`
      SELECT constraint_name 
      FROM information_schema.table_constraints 
      WHERE table_name = 'inventory_ingredients' 
      AND constraint_name = 'inventory_ingredients_barcode_key'
    `);
    
    if (constraintCheck.rows.length > 0) {
      console.log('[Inventory Migration] Dropping old barcode unique constraint...');
      await pool.query(`
        ALTER TABLE inventory_ingredients DROP CONSTRAINT inventory_ingredients_barcode_key
      `);
      
      console.log('[Inventory Migration] Adding new tenant-aware barcode unique constraint...');
      await pool.query(`
        ALTER TABLE inventory_ingredients 
        ADD CONSTRAINT inventory_ingredients_barcode_tenant_unique 
        UNIQUE (barcode, tenant_id)
      `);
      
      console.log('[Inventory Migration] Barcode constraint migration completed successfully!');
    }
    barcodeMigrationRun = true;
  } catch (err: any) {
    // If constraint already exists or other issues, log but don't fail
    if (err.code !== '23505') { // Not a duplicate constraint error
      console.error('[Inventory Migration] Warning:', err.message);
    }
    barcodeMigrationRun = true;
  }
}

// ============================================================
// MIDDLEWARE: Set tenant_id from auth token (use user_id for isolation)
// ============================================================
function setTenantId(req: Request, res: Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No authorization token provided' });
  }

  const token = authHeader.substring(7);
  const verified = verifyToken(token);
  if (!verified) {
    return res.status(401).json({ error: 'Invalid token - no valid user ID' });
  }

  const userId = verified.sub;
  (req as any).userId = userId; // Also set userId for compatibility

  // Use user_id as tenant_id for proper isolation
  // Each user sees only their own inventory data
  req.headers['x-tenant-id'] = userId;

  next();
}

// Alias for authMiddleware compatibility
const authMiddleware = setTenantId;

router.use(setTenantId);

// ============================================================
// GET CURRENT TENANT ID
// ============================================================
function getTenantId(req: Request): string {
  const tenantId = req.headers['x-tenant-id'] as string;
  if (!tenantId || tenantId === 'default') {
    throw new Error('No valid tenant_id found');
  }
  return tenantId;
}

function buildTenantWhereClause(tenantId: string, tableAlias: string = ''): string {
  const prefix = tableAlias ? `${tableAlias}.` : '';
  return `${prefix}tenant_id = '${tenantId}'`;
}

// ============================================================
// UNITS OF MEASUREMENT
// ============================================================

router.get('/units', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    // Include both tenant-specific units and default units
    const result = await getPool().query(
      `SELECT id, code, name_ar, name_en, tenant_id FROM inventory_units 
       WHERE tenant_id = $1 OR tenant_id = 'default' 
       ORDER BY code`,
      [tenantId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('[Inventory] Error fetching units:', error);
    res.status(500).json({ error: 'Failed to fetch units' });
  }
});

// ============================================================
// INGREDIENTS (CRUD)
// ============================================================

router.get('/ingredients', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const whereClause = buildTenantWhereClause(tenantId, 'i');
    console.log('[Inventory] Fetching ingredients for tenant:', tenantId, 'WHERE:', whereClause);
    const result = await getPool().query(
      `SELECT
        i.*,
        u.code as unit_code,
        u.name_ar as unit_name_ar,
        u.name_en as unit_name_en,
        CASE
          WHEN i.current_stock <= 0 THEN 'out_of_stock'
          WHEN i.current_stock <= i.min_stock_threshold THEN 'low_stock'
          ELSE 'in_stock'
        END as stock_status
       FROM inventory_ingredients i
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE ${whereClause} AND i.is_active = 1
       ORDER BY i.name`
    );
    console.log('[Inventory] Found', result.rows.length, 'ingredients');
    res.json(result.rows);
  } catch (error) {
    console.error('[Inventory] Error fetching ingredients:', error);
    res.status(500).json({ error: 'Failed to fetch ingredients' });
  }
});

router.get('/ingredients/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getPool().query(
      `SELECT i.*, u.* FROM inventory_ingredients i
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE i.id = $1 AND i.tenant_id = $2`,
      [req.params.id, tenantId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Ingredient not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('[Inventory] Error fetching ingredient:', error);
    res.status(500).json({ error: 'Failed to fetch ingredient' });
  }
});

router.post('/ingredients', async (req: Request, res: Response) => {
  try {
    // Ensure barcode constraint is tenant-aware
    await ensureBarcodeConstraint();
    
    const tenantId = getTenantId(req);
    const input: CreateIngredientInput = req.body;

    // Use the actual tenant_id to isolate data per user
    const result = await getPool().query(
      `INSERT INTO inventory_ingredients
       (tenant_id, name, barcode, unit_id, current_stock, min_stock_threshold,
        max_stock_threshold, cost_per_unit, supplier, location, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        tenantId,
        input.name,
        input.barcode || null,
        input.unit_id,
        input.current_stock || 0,
        input.min_stock_threshold || 0,
        input.max_stock_threshold || null,
        input.cost_per_unit || 0,
        input.supplier || null,
        input.location || null,
        input.category || null,
      ]
    );

    // Create initial stock movement
    if (input.current_stock && input.current_stock > 0) {
      await getPool().query(
        `INSERT INTO inventory_stock_movements
         (tenant_id, ingredient_id, movement_type, quantity, unit_id,
          reference_type, reason, previous_stock, new_stock, performed_by)
         VALUES ($1, $2, 'addition', $3, $4, 'manual', 'Initial stock', 0, $3, $5)`,
        [tenantId, result.rows[0].id, input.current_stock, input.unit_id, tenantId]
      );
    }
    
    // Invalidate inventory cache
    cache.invalidatePattern(`inventory:.*:${tenantId}`);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('[Inventory] Error creating ingredient:', error);
    res.status(500).json({ error: 'Failed to create ingredient' });
  }
});

router.put('/ingredients/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const input: UpdateIngredientInput = req.body;

    const result = await getPool().query(
      `UPDATE inventory_ingredients
       SET name = COALESCE($2, name),
           barcode = COALESCE($3, barcode),
           unit_id = COALESCE($4, unit_id),
           min_stock_threshold = COALESCE($5, min_stock_threshold),
           max_stock_threshold = COALESCE($6, max_stock_threshold),
           cost_per_unit = COALESCE($7, cost_per_unit),
           supplier = COALESCE($8, supplier),
           location = COALESCE($9, location),
           category = COALESCE($10, category)
       WHERE id = $1 AND tenant_id = $11
       RETURNING *`,
      [
        req.params.id,
        input.name,
        input.barcode,
        input.unit_id,
        input.min_stock_threshold,
        input.max_stock_threshold,
        input.cost_per_unit,
        input.supplier,
        input.location,
        input.category,
        tenantId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Ingredient not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('[Inventory] Error updating ingredient:', error);
    res.status(500).json({ error: 'Failed to update ingredient' });
  }
});

router.delete('/ingredients/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getPool().query(
      `UPDATE inventory_ingredients
       SET is_active = 0
       WHERE id = $1 AND tenant_id = $2
       RETURNING *`,
      [req.params.id, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Ingredient not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('[Inventory] Error deleting ingredient:', error);
    res.status(500).json({ error: 'Failed to delete ingredient' });
  }
});

router.post('/ingredients/:id/adjust', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const { quantity, reason } = req.body;

    // Get current stock
    const current = await getPool().query(
      `SELECT id, tenant_id, ingredient_id, current_stock, min_stock_threshold, unit_id FROM inventory_ingredients WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId]
    );

    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Ingredient not found' });
    }

    const ingredient = current.rows[0];
    const newStock = ingredient.current_stock + quantity;

    // Update stock
    await getPool().query(
      `UPDATE inventory_ingredients
       SET current_stock = $1
       WHERE id = $2 AND tenant_id = $3`,
      [newStock, req.params.id, tenantId]
    );

    // Create stock movement
    await getPool().query(
      `INSERT INTO inventory_stock_movements
       (tenant_id, ingredient_id, movement_type, quantity, unit_id,
        reference_type, reason, previous_stock, new_stock, performed_by)
       VALUES ($1, $2, $3, $4, $5, 'manual', $6, $7, $8, $9)`,
      [
        tenantId,
        req.params.id,
        quantity >= 0 ? 'addition' : 'deduction',
        quantity,
        ingredient.unit_id,
        reason || 'Manual adjustment',
        ingredient.current_stock,
        newStock,
        tenantId,
      ]
    );

    // Check for alerts
    if (newStock <= ingredient.min_stock_threshold) {
      await getPool().query(
        `INSERT INTO inventory_stock_alerts
         (tenant_id, ingredient_id, alert_type, current_stock, threshold)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          tenantId,
          req.params.id,
          newStock <= 0 ? 'out_of_stock' : 'low_stock',
          newStock,
          ingredient.min_stock_threshold,
        ]
      );
    }

    res.json({ success: true, new_stock: newStock });
  } catch (error) {
    console.error('[Inventory] Error adjusting stock:', error);
    res.status(500).json({ error: 'Failed to adjust stock' });
  }
});

// ============================================================
// RECIPES (CRUD)
// ============================================================

router.get('/recipes', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const whereClause = buildTenantWhereClause(tenantId, 'r');
    const result = await getPool().query(
      `SELECT id, tenant_id, product_id, product_name, is_active, created_at FROM inventory_recipes r
       WHERE ${whereClause} AND r.is_active = 1
       ORDER BY r.product_name`
    );
    res.json(result.rows);
  } catch (error) {
    console.error('[Inventory] Error fetching recipes:', error);
    res.status(500).json({ error: 'Failed to fetch recipes' });
  }
});

router.get('/recipes/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getPool().query(
      `SELECT id, tenant_id, product_id, product_name, is_active, created_at FROM inventory_recipes
       WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    // Fetch recipe items
    const items = await getPool().query(
      `SELECT ri.*, i.name as ingredient_name, u.code as unit_code
       FROM inventory_recipe_items ri
       LEFT JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       LEFT JOIN inventory_units u ON ri.unit_id = u.id
       WHERE ri.recipe_id = $1`,
      [req.params.id]
    );

    res.json({ ...result.rows[0], items: items.rows });
  } catch (error) {
    console.error('[Inventory] Error fetching recipe:', error);
    res.status(500).json({ error: 'Failed to fetch recipe' });
  }
});

router.get('/recipes/by-product/:productId', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getPool().query(
      `SELECT id, tenant_id, product_id, product_name, is_active, created_at FROM inventory_recipes
       WHERE product_id = $1 AND tenant_id = $2 AND is_active = 1`,
      [req.params.productId, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    // Fetch recipe items
    const items = await getPool().query(
      `SELECT ri.*, i.name as ingredient_name, u.code as unit_code
       FROM inventory_recipe_items ri
       LEFT JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       LEFT JOIN inventory_units u ON ri.unit_id = u.id
       WHERE ri.recipe_id = $1`,
      [result.rows[0].id]
    );

    res.json({ ...result.rows[0], items: items.rows });
  } catch (error) {
    console.error('[Inventory] Error fetching recipe by product:', error);
    res.status(500).json({ error: 'Failed to fetch recipe' });
  }
});

router.post('/recipes', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const input: CreateRecipeInput = req.body;

    const result = await getPool().query(
      `INSERT INTO inventory_recipes
       (tenant_id, product_id, product_name, description, serves, preparation_time)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        tenantId,
        input.product_id,
        input.product_name,
        input.description || null,
        input.serves || 1,
        input.preparation_time || null,
      ]
    );

    const recipe = result.rows[0];

    // Insert recipe items
    for (const item of input.items) {
      await getPool().query(
        `INSERT INTO inventory_recipe_items
         (recipe_id, ingredient_id, quantity, unit_id, optional)
         VALUES ($1, $2, $3, $4, $5)`,
        [recipe.id, item.ingredient_id, item.quantity, item.unit_id, item.optional ? 1 : 0]
      );
    }

    // Calculate total cost
    const costResult = await getPool().query(
      `SELECT SUM(i.cost_per_unit * ri.quantity) as total_cost
       FROM inventory_recipe_items ri
       JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       WHERE ri.recipe_id = $1`,
      [recipe.id]
    );

    const totalCost = costResult.rows[0]?.total_cost || 0;

    await getPool().query(
      `UPDATE inventory_recipes
       SET total_cost = $1
       WHERE id = $2`,
      [totalCost, recipe.id]
    );

    res.status(201).json({ ...recipe, total_cost: totalCost });
  } catch (error) {
    console.error('[Inventory] Error creating recipe:', error);
    res.status(500).json({ error: 'Failed to create recipe' });
  }
});

router.put('/recipes/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const input: UpdateRecipeInput = req.body;

    // Update recipe
    await getPool().query(
      `UPDATE inventory_recipes
       SET product_name = COALESCE($2, product_name),
           description = COALESCE($3, description),
           serves = COALESCE($4, serves),
           preparation_time = COALESCE($5, preparation_time)
       WHERE id = $1 AND tenant_id = $6`,
      [
        req.params.id,
        input.product_name,
        input.description,
        input.serves,
        input.preparation_time,
        tenantId,
      ]
    );

    // Delete existing items
    await getPool().query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id = $1`,
      [req.params.id]
    );

    // Insert new items
    if (input.items) {
      for (const item of input.items) {
        await getPool().query(
          `INSERT INTO inventory_recipe_items
           (recipe_id, ingredient_id, quantity, unit_id, optional)
           VALUES ($1, $2, $3, $4, $5)`,
          [req.params.id, item.ingredient_id, item.quantity, item.unit_id, item.optional ? 1 : 0]
        );
      }
    }

    // Recalculate cost
    const costResult = await getPool().query(
      `SELECT SUM(i.cost_per_unit * ri.quantity) as total_cost
       FROM inventory_recipe_items ri
       JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       WHERE ri.recipe_id = $1`,
      [req.params.id]
    );

    const totalCost = costResult.rows[0]?.total_cost || 0;

    await getPool().query(
      `UPDATE inventory_recipes
       SET total_cost = $1
       WHERE id = $2`,
      [totalCost, req.params.id]
    );

    res.json({ success: true, total_cost: totalCost });
  } catch (error) {
    console.error('[Inventory] Error updating recipe:', error);
    res.status(500).json({ error: 'Failed to update recipe' });
  }
});

router.delete('/recipes/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    await getPool().query(
      `UPDATE inventory_recipes
       SET is_active = 0
       WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('[Inventory] Error deleting recipe:', error);
    res.status(500).json({ error: 'Failed to delete recipe' });
  }
});

router.get('/recipes/:id/cost', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);

    const recipe = await getPool().query(
      `SELECT id, tenant_id, product_id, product_name, is_active, created_at FROM inventory_recipes WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId]
    );

    if (recipe.rows.length === 0) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    const items = await getPool().query(
      `SELECT 
        ri.*,
        i.name as ingredient_name,
        i.cost_per_unit,
        u.code as unit_code
       FROM inventory_recipe_items ri
       JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       JOIN inventory_units u ON ri.unit_id = u.id
       WHERE ri.recipe_id = $1`,
      [req.params.id]
    );

    const breakdown = items.rows.map((item) => ({
      ingredient_id: item.ingredient_id,
      ingredient_name: item.ingredient_name,
      quantity: item.quantity,
      unit: item.unit_code,
      cost_per_unit: item.cost_per_unit,
      total_cost: item.cost_per_unit * item.quantity,
    }));

    const totalCost = breakdown.reduce((sum, item) => sum + item.total_cost, 0);

    res.json({
      recipe_id: req.params.id,
      recipe_name: recipe.rows[0].product_name,
      serves: recipe.rows[0].serves,
      cost_per_serving: totalCost / recipe.rows[0].serves,
      totalCost,
      breakdown,
    });
  } catch (error) {
    console.error('[Inventory] Error calculating recipe cost:', error);
    res.status(500).json({ error: 'Failed to calculate recipe cost' });
  }
});

// ============================================================
// STOCK MOVEMENTS
// ============================================================

router.get('/stock-movements', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const { ingredient_id, limit = '50' } = req.query;

    let query = `
      SELECT sm.*, i.name as ingredient_name, u.code as unit_code
      FROM inventory_stock_movements sm
      LEFT JOIN inventory_ingredients i ON sm.ingredient_id = i.id
      LEFT JOIN inventory_units u ON sm.unit_id = u.id
      WHERE sm.tenant_id = $1
    `;
    const params: any[] = [tenantId];

    if (ingredient_id) {
      query += ` AND sm.ingredient_id = $2`;
      params.push(ingredient_id);
    }

    query += ` ORDER BY sm.created_at DESC LIMIT $${params.length + 1}`;
    params.push(parseInt(limit as string));

    const result = await getPool().query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error('[Inventory] Error fetching stock movements:', error);
    res.status(500).json({ error: 'Failed to fetch stock movements' });
  }
});

router.post('/stock-movements', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const input: StockMovementInput = req.body;

    // Get current stock
    const current = await getPool().query(
      `SELECT * FROM inventory_ingredients WHERE id = $1 AND tenant_id = $2`,
      [input.ingredient_id, tenantId]
    );

    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Ingredient not found' });
    }

    const ingredient = current.rows[0];
    const newStock = ingredient.current_stock + input.quantity;

    // Update stock
    await getPool().query(
      `UPDATE inventory_ingredients
       SET current_stock = $1
       WHERE id = $2 AND tenant_id = $3`,
      [newStock, input.ingredient_id, tenantId]
    );

    // Create stock movement
    const result = await getPool().query(
      `INSERT INTO inventory_stock_movements
       (tenant_id, ingredient_id, movement_type, quantity, unit_id,
        reference_type, reference_id, reason, previous_stock, new_stock, performed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        tenantId,
        input.ingredient_id,
        input.movement_type,
        input.quantity,
        input.unit_id,
        input.reference_type || null,
        input.reference_id || null,
        input.reason || null,
        ingredient.current_stock,
        newStock,
        tenantId,
      ]
    );

    // Check for alerts
    if (newStock <= ingredient.min_stock_threshold) {
      await getPool().query(
        `INSERT INTO inventory_stock_alerts
         (tenant_id, ingredient_id, alert_type, current_stock, threshold)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          tenantId,
          input.ingredient_id,
          newStock <= 0 ? 'out_of_stock' : 'low_stock',
          newStock,
          ingredient.min_stock_threshold,
        ]
      );
    }

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('[Inventory] Error creating stock movement:', error);
    res.status(500).json({ error: 'Failed to create stock movement' });
  }
});

router.delete('/stock-movements/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getPool().query(
      `DELETE FROM inventory_stock_movements
       WHERE id = $1 AND tenant_id = $2
       RETURNING *`,
      [req.params.id, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Stock movement not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('[Inventory] Error deleting stock movement:', error);
    res.status(500).json({ error: 'Failed to delete stock movement' });
  }
});

// ============================================================
// STOCK ALERTS
// ============================================================

router.get('/stock-alerts', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const { resolved = 'false' } = req.query;

    const result = await getPool().query(
      `SELECT sa.*, i.name as ingredient_name
       FROM inventory_stock_alerts sa
       LEFT JOIN inventory_ingredients i ON sa.ingredient_id = i.id
       WHERE sa.tenant_id = $1 AND sa.is_resolved = $2
       ORDER BY sa.created_at DESC`,
      [tenantId, resolved === 'true' ? 1 : 0]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('[Inventory] Error fetching stock alerts:', error);
    res.status(500).json({ error: 'Failed to fetch stock alerts' });
  }
});

router.post('/stock-alerts/:id/resolve', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);

    await getPool().query(
      `UPDATE inventory_stock_alerts
       SET is_resolved = true, resolved_at = NOW()
       WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('[Inventory] Error resolving alert:', error);
    res.status(500).json({ error: 'Failed to resolve alert' });
  }
});

// ============================================================
// DASHBOARD STATS
// ============================================================

router.get('/dashboard/stats', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const whereClause = buildTenantWhereClause(tenantId, 'i');

    // Get total ingredients
    const totalIngredientsResult = await getPool().query(
      `SELECT COUNT(*) as count FROM inventory_ingredients i WHERE ${whereClause} AND i.is_active = 1`
    );
    const totalIngredients = Number(totalIngredientsResult.rows[0].count) || 0;

    // Get low stock count
    const lowStockResult = await getPool().query(
      `SELECT COUNT(*) as count FROM inventory_ingredients i
       WHERE ${whereClause} AND i.is_active = 1
       AND i.current_stock > 0 AND i.current_stock <= i.min_stock_threshold`
    );
    const lowStock = Number(lowStockResult.rows[0].count) || 0;

    // Get out of stock count
    const outOfStockResult = await getPool().query(
      `SELECT COUNT(*) as count FROM inventory_ingredients i
       WHERE ${whereClause} AND i.is_active = 1 AND i.current_stock <= 0`
    );
    const outOfStock = Number(outOfStockResult.rows[0].count) || 0;

    // Get total recipes
    const totalRecipesResult = await getPool().query(
      `SELECT COUNT(*) as count FROM inventory_recipes r WHERE ${buildTenantWhereClause(tenantId, 'r')} AND r.is_active = 1`
    );
    const totalRecipes = Number(totalRecipesResult.rows[0].count) || 0;

    res.json({
      total_ingredients: totalIngredients,
      low_stock_count: lowStock,
      out_of_stock_count: outOfStock,
      total_recipes: totalRecipes,
    });
  } catch (error) {
    console.error('[Inventory] Error fetching dashboard stats:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

// ============================================================
// AUTOMATIC STOCK DEDUCTION FOR ORDERS
// ============================================================

router.post('/orders/:orderId/deduct-stock', async (req: Request, res: Response) => {
  try {
    const tenantId = getTenantId(req);
    const { orderId } = req.params;
    const pool = getPool();

    console.log('[Inventory] Deducting stock for order:', orderId, 'tenant:', tenantId);

    // Get order items from delivery_hub_order_items
    const orderItemsResult = await pool.query(
      `SELECT product_id, quantity FROM delivery_hub_order_items WHERE order_id = $1`,
      [orderId]
    );

    if (orderItemsResult.rows.length === 0) {
      console.log('[Inventory] No items found for order:', orderId);
      return res.json({ success: true, message: 'No items to deduct' });
    }

    console.log('[Inventory] Found', orderItemsResult.rows.length, 'order items');

    // Process each item
    for (const item of orderItemsResult.rows) {
      // Get recipe for this product
      const recipeResult = await pool.query(
        `SELECT id, tenant_id, product_id, product_name, is_active, created_at FROM inventory_recipes
         WHERE product_id = $1 AND tenant_id = $2 AND is_active = 1`,
        [item.product_id, tenantId]
      );

      if (recipeResult.rows.length === 0) {
        console.log('[Inventory] No recipe found for product:', item.product_id);
        continue;
      }

      const recipe = recipeResult.rows[0];
      console.log('[Inventory] Found recipe:', recipe.id, 'for product:', item.product_id);

      // Get recipe items
      const recipeItemsResult = await pool.query(
        `SELECT * FROM inventory_recipe_items WHERE recipe_id = $1`,
        [recipe.id]
      );

      console.log('[Inventory] Found', recipeItemsResult.rows.length, 'recipe items');

      // Deduct stock for each ingredient
      for (const recipeItem of recipeItemsResult.rows) {
        const quantityToDeduct = recipeItem.quantity * item.quantity;

        // Get current stock
        const currentResult = await pool.query(
          `SELECT * FROM inventory_ingredients WHERE id = $1 AND tenant_id = $2`,
          [recipeItem.ingredient_id, tenantId]
        );

        if (currentResult.rows.length === 0) {
          console.log('[Inventory] Ingredient not found:', recipeItem.ingredient_id);
          continue;
        }

        const ingredient = currentResult.rows[0];
        const newStock = ingredient.current_stock - quantityToDeduct;

        console.log('[Inventory] Deducting', quantityToDeduct, 'from ingredient', ingredient.name, 'new stock:', newStock);

        // Update stock
        await pool.query(
          `UPDATE inventory_ingredients
           SET current_stock = $1
           WHERE id = $2 AND tenant_id = $3`,
          [newStock, recipeItem.ingredient_id, tenantId]
        );

        // Create stock movement
        await pool.query(
          `INSERT INTO inventory_stock_movements
           (tenant_id, ingredient_id, movement_type, quantity, unit_id,
            reference_type, reference_id, reason, previous_stock, new_stock, performed_by)
           VALUES ($1, $2, 'deduction', $3, $4, 'order', $5, 'Order fulfillment', $6, $7, $8)`,
          [
            tenantId,
            recipeItem.ingredient_id,
            -quantityToDeduct,
            recipeItem.unit_id,
            orderId,
            ingredient.current_stock,
            newStock,
            tenantId
          ]
        );

        // Check for alerts
        if (newStock <= ingredient.min_stock_threshold) {
          await pool.query(
            `INSERT INTO inventory_stock_alerts
             (tenant_id, ingredient_id, alert_type, current_stock, threshold)
             VALUES ($1, $2, $3, $4, $5)`,
            [
              tenantId,
              recipeItem.ingredient_id,
              newStock <= 0 ? 'out_of_stock' : 'low_stock',
              newStock,
              ingredient.min_stock_threshold
            ]
          );
        }
      }
    }

    res.json({ success: true, message: 'Stock deducted successfully' });
  } catch (error) {
    console.error('[Inventory] Error deducting stock for order:', error);
    res.status(500).json({ error: 'Failed to deduct stock' });
  }
});

// ============================================================
// BATCH STOCK UPDATE FROM INVOICE IMPORT
// ============================================================

// Track ongoing operations to prevent double updates
const ongoingOperations = new Map<string, boolean>();

router.post('/batch-update-stock', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { operation_id, updates } = req.body as {
      operation_id: string;
      updates: Array<{
        ingredient_id: string;
        new_stock: number;
        delta: number;
      }>;
    };

    if (!operation_id || !Array.isArray(updates) || updates.length === 0) {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }

    // Check if this operation is already in progress (prevent double updates)
    if (ongoingOperations.has(operation_id)) {
      res.status(409).json({ error: 'Operation already in progress' });
      return;
    }

    // Lock this operation
    ongoingOperations.set(operation_id, true);

    try {
      const pool = getPool();

      // Get tenant_id for the user
      const tenantResult = await pool.query(
        'SELECT id FROM tenants WHERE user_id = $1 LIMIT 1',
        [userId]
      );

      if (tenantResult.rows.length === 0) {
        res.status(404).json({ error: 'Tenant not found' });
        return;
      }

      const tenantId = tenantResult.rows[0].id;

      // Process each update
      for (const update of updates) {
        const { ingredient_id, new_stock, delta } = update;

        // Get current stock
        const currentResult = await pool.query(
          'SELECT current_stock FROM inventory_ingredients WHERE id = $1 AND tenant_id = $2',
          [ingredient_id, tenantId]
        );

        if (currentResult.rows.length === 0) {
          console.warn(`[Inventory Import] Ingredient ${ingredient_id} not found for tenant ${tenantId}`);
          continue;
        }

        const currentStock = currentResult.rows[0].current_stock;

        // Update stock
        await pool.query(
          `UPDATE inventory_ingredients
           SET current_stock = $1, updated_at = NOW()
           WHERE id = $2 AND tenant_id = $3`,
          [new_stock, ingredient_id, tenantId]
        );

        // Create stock movement
        await pool.query(
          `INSERT INTO inventory_stock_movements
           (tenant_id, ingredient_id, movement_type, quantity, unit_id,
            reference_type, reference_id, reason, previous_stock, new_stock, performed_by)
           VALUES ($1, $2, 'addition', $3, (SELECT unit_id FROM inventory_ingredients WHERE id = $2),
            'invoice_import', $4, 'Imported from invoice', $5, $6, $7)`,
          [
            tenantId,
            ingredient_id,
            delta,
            operation_id,
            currentStock,
            new_stock,
            userId
          ]
        );

        // Check for alerts
        const ingredientResult = await pool.query(
          'SELECT min_stock_threshold FROM inventory_ingredients WHERE id = $1',
          [ingredient_id]
        );

        if (ingredientResult.rows.length > 0) {
          const threshold = ingredientResult.rows[0].min_stock_threshold || 0;
          if (new_stock <= threshold) {
            await pool.query(
              `INSERT INTO inventory_stock_alerts
               (tenant_id, ingredient_id, alert_type, current_stock, threshold)
               VALUES ($1, $2, $3, $4, $5)`,
              [
                tenantId,
                ingredient_id,
                new_stock <= 0 ? 'out_of_stock' : 'low_stock',
                new_stock,
                threshold
              ]
            );
          }
        }
      }

      res.json({
        success: true,
        message: `Updated ${updates.length} products successfully`,
        updated_count: updates.length
      });
    } finally {
      // Release the lock
      ongoingOperations.delete(operation_id);
    }
  } catch (error) {
    console.error('[Inventory] Error in batch stock update:', error);
    res.status(500).json({ error: 'Failed to update stock' });
  }
});

export default router;
