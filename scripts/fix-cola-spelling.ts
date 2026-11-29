import { getPool } from '../server/db.ts';

async function fixColaSpelling() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const productId = '00000000-0000-0000-0000-000000000002';
    
    // Get the user's created cola (كوك اكولا)
    const cola = await pool.query(
      `SELECT id, unit_id FROM inventory_ingredients WHERE name = 'كوك اكولا' AND tenant_id = $1 LIMIT 1`,
      [userId]
    );
    
    if (cola.rows.length === 0) {
      console.log('Cola (كوكا كولا) not found');
      process.exit(1);
    }
    
    const colaId = cola.rows[0].id;
    const colaUnitId = cola.rows[0].unit_id;
    console.log(`Cola ID: ${colaId}, Unit ID: ${colaUnitId}`);
    
    // Get unit for cola
    const colaUnit = await pool.query(
      `SELECT unit_id FROM inventory_ingredients WHERE id = $1`,
      [colaId]
    );
    const colaUnitIdFinal = colaUnit.rows[0].unit_id;
    
    // Get burger recipe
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
    
    // Remove duplicate زيت (the 2000 one)
    await pool.query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id = $1 AND quantity = 2000`,
      [recipeId]
    );
    console.log('Removed duplicate oil (2000)');
    
    // Remove existing cola entry
    await pool.query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id = $1 AND ingredient_id = $2`,
      [recipeId, colaId]
    );
    console.log('Removed existing cola entry');
    
    // Add correct cola (كوك اكولا)
    await pool.query(
      `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1, $2, 10, $3)`,
      [recipeId, colaId, colaUnitIdFinal]
    );
    console.log('✅ Added correct cola (كوك اكولا) to recipe');
    
    // Show final recipe
    const finalRecipe = await pool.query(
      `SELECT ri.ingredient_id, i.name as ingredient_name, ri.quantity
       FROM inventory_recipe_items ri
       JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       WHERE ri.recipe_id = $1`,
      [recipeId]
    );
    
    console.log('\nFinal burger recipe:');
    finalRecipe.rows.forEach(row => {
      console.log(`  - ${row.ingredient_name}: ${row.quantity}`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixColaSpelling();
