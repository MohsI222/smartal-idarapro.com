import { getPool } from '../server/db.ts';

async function fixJuiceRecipeFinal() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const productId = '00000000-0000-0000-0000-000000000004'; // عصير طبيعي مثلج
    
    // Get ingredient IDs
    const milk = await pool.query(
      `SELECT id FROM inventory_ingredients WHERE name = 'الحليب' AND tenant_id = $1 LIMIT 1`,
      [userId]
    );
    
    const lemon = await pool.query(
      `SELECT id FROM inventory_ingredients WHERE name LIKE '%ليمون%' AND tenant_id = $1 LIMIT 1`,
      [userId]
    );
    
    if (milk.rows.length === 0 || lemon.rows.length === 0) {
      console.log('Missing ingredients!');
      console.log('Milk:', milk.rows.length);
      console.log('Lemon:', lemon.rows.length);
      process.exit(1);
    }
    
    const milkId = milk.rows[0].id;
    const lemonId = lemon.rows[0].id;
    
    console.log(`Milk ID: ${milkId}`);
    console.log(`Lemon ID: ${lemonId}`);
    
    // Get units
    const milkUnit = await pool.query(
      `SELECT unit_id FROM inventory_ingredients WHERE id = $1`,
      [milkId]
    );
    
    const lemonUnit = await pool.query(
      `SELECT unit_id FROM inventory_ingredients WHERE id = $1`,
      [lemonId]
    );
    
    const milkUnitId = milkUnit.rows[0].unit_id;
    const lemonUnitId = lemonUnit.rows[0].unit_id;
    
    console.log(`Milk Unit ID: ${milkUnitId}`);
    console.log(`Lemon Unit ID: ${lemonUnitId}`);
    
    // Delete the wrong recipe for this product
    await pool.query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id IN (
        SELECT id FROM inventory_recipes WHERE product_id = $1 AND tenant_id = $2
      )`,
      [productId, userId]
    );
    
    await pool.query(
      `DELETE FROM inventory_recipes WHERE product_id = $1 AND tenant_id = $2`,
      [productId, userId]
    );
    
    console.log('Deleted wrong recipe');
    
    // Create new correct recipe
    const recipeId = `recipe-${Date.now()}`;
    
    await pool.query(
      `INSERT INTO inventory_recipes (id, product_id, tenant_id, product_name) VALUES ($1, $2, $3, $4)`,
      [recipeId, productId, userId, 'عصير طبيعي مثلج']
    );
    
    // Add milk
    await pool.query(
      `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1, $2, 200, $3)`,
      [recipeId, milkId, milkUnitId]
    );
    
    // Add lemon
    await pool.query(
      `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1, $2, 1, $3)`,
      [recipeId, lemonId, lemonUnitId]
    );
    
    // Link product to recipe
    await pool.query(
      `UPDATE delivery_hub_products SET recipe_id = $1 WHERE id = $2`,
      [recipeId, productId]
    );
    
    console.log(`✅ Created recipe ${recipeId} with milk and lemon`);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixJuiceRecipeFinal();
