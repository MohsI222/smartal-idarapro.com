import { getPool } from '../server/db.ts';

async function addOilToBurgerRecipe() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const productId = '00000000-0000-0000-0000-000000000002'; // برجر لحم مشوي فاخر
    
    // Get oil ingredient
    const oil = await pool.query(
      `SELECT id, unit_id FROM inventory_ingredients WHERE name LIKE '%زيت%' AND tenant_id = $1 LIMIT 1`,
      [userId]
    );
    
    if (oil.rows.length === 0) {
      console.log('Oil ingredient not found');
      process.exit(1);
    }
    
    const oilId = oil.rows[0].id;
    const oilUnitId = oil.rows[0].unit_id;
    
    console.log(`Oil ID: ${oilId}, Unit ID: ${oilUnitId}`);
    
    // Get the burger recipe
    const recipe = await pool.query(
      `SELECT id FROM inventory_recipes WHERE product_id = $1 AND tenant_id = $2 LIMIT 1`,
      [productId, userId]
    );
    
    if (recipe.rows.length === 0) {
      console.log('Burger recipe not found');
      process.exit(1);
    }
    
    const recipeId = recipe.rows[0].id;
    console.log(`Recipe ID: ${recipeId}`);
    
    // Check if oil already in recipe
    const existing = await pool.query(
      `SELECT * FROM inventory_recipe_items WHERE recipe_id = $1 AND ingredient_id = $2`,
      [recipeId, oilId]
    );
    
    if (existing.rows.length > 0) {
      console.log('Oil already in recipe');
    } else {
      // Add oil to recipe
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1, $2, 10, $3)`,
        [recipeId, oilId, oilUnitId]
      );
      console.log('✅ Added oil to burger recipe');
    }
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

addOilToBurgerRecipe();
