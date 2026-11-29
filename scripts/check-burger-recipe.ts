import { getPool } from '../server/db.ts';

async function checkBurgerRecipe() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const productId = '00000000-0000-0000-0000-000000000002';
    
    // Get burger recipe items
    const recipe = await pool.query(
      `SELECT r.id, ri.ingredient_id, i.name as ingredient_name, ri.quantity
       FROM inventory_recipes r
       LEFT JOIN inventory_recipe_items ri ON r.id = ri.recipe_id
       LEFT JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       WHERE r.product_id = $1 AND r.tenant_id = $2`,
      [productId, userId]
    );
    
    console.log('Current burger recipe items:');
    recipe.rows.forEach(row => {
      if (row.ingredient_name) {
        console.log(`  - ${row.ingredient_name}: ${row.quantity}`);
      }
    });
    
    // Get cola ingredient
    const cola = await pool.query(
      `SELECT id, unit_id FROM inventory_ingredients WHERE name LIKE '%كوكا%' AND tenant_id = $1 LIMIT 1`,
      [userId]
    );
    
    if (cola.rows.length > 0) {
      console.log(`\nCola ID: ${cola.rows[0].id}, Unit ID: ${cola.rows[0].unit_id}`);
      
      // Check if cola in recipe
      const recipeId = recipe.rows[0]?.id;
      if (recipeId) {
        const existing = await pool.query(
          `SELECT * FROM inventory_recipe_items WHERE recipe_id = $1 AND ingredient_id = $2`,
          [recipeId, cola.rows[0].id]
        );
        
        if (existing.rows.length === 0) {
          console.log('Cola NOT in recipe - adding it now...');
          await pool.query(
            `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1, $2, 10, $3)`,
            [recipeId, cola.rows[0].id, cola.rows[0].unit_id]
          );
          console.log('✅ Added cola to recipe');
        } else {
          console.log('Cola already in recipe');
        }
      }
    } else {
      console.log('Cola ingredient not found');
    }
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkBurgerRecipe();
