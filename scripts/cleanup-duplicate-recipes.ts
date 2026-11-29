import { getPool } from '../server/db.ts';

async function cleanupDuplicateRecipes() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    
    console.log('Step 1: Finding all recipes for user...');
    const recipes = await pool.query(
      `SELECT id, product_id, tenant_id FROM inventory_recipes WHERE tenant_id = $1`,
      [userId]
    );
    
    console.log(`Found ${recipes.rows.length} recipes`);
    
    // Group by product_id
    const byProduct: Record<string, any[]> = {};
    recipes.rows.forEach(r => {
      if (!byProduct[r.product_id]) byProduct[r.product_id] = [];
      byProduct[r.product_id].push(r);
    });
    
    console.log('\nStep 2: Identifying duplicates...');
    for (const [productId, recipeList] of Object.entries(byProduct)) {
      if (recipeList.length > 1) {
        console.log(`Product ${productId} has ${recipeList.length} recipes - keeping first, deleting others`);
        
        // Keep the first one, delete the rest
        const toKeep = recipeList[0];
        const toDelete = recipeList.slice(1);
        
        for (const recipe of toDelete) {
          console.log(`  Deleting recipe ${recipe.id}`);
          await pool.query('DELETE FROM inventory_recipe_items WHERE recipe_id = $1', [recipe.id]);
          await pool.query('DELETE FROM inventory_recipes WHERE id = $1', [recipe.id]);
        }
      }
    }
    
    console.log('\nStep 3: Verifying remaining recipes...');
    const remaining = await pool.query(
      `SELECT r.id, r.product_id, ri.ingredient_id, i.name as ingredient_name, ri.quantity
       FROM inventory_recipes r
       LEFT JOIN inventory_recipe_items ri ON r.id = ri.recipe_id
       LEFT JOIN inventory_ingredients i ON ri.ingredient_id = i.id
       WHERE r.tenant_id = $1
       ORDER BY r.product_id`,
      [userId]
    );
    
    console.log('Remaining recipes:');
    for (const row of remaining.rows) {
      if (row.ingredient_name) {
        console.log(`  Product: ${row.product_id} - Ingredient: ${row.ingredient_name} (${row.quantity})`);
      }
    }
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

cleanupDuplicateRecipes();
