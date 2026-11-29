import { getPool } from '../server/db.ts';

async function checkJuiceRecipe() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    
    console.log('Step 1: Checking all recipes for user...');
    const recipes = await pool.query(
      `SELECT r.id, r.product_id, r.tenant_id
       FROM inventory_recipes r
       WHERE r.tenant_id = $1`,
      [userId]
    );
    console.log(`Found ${recipes.rows.length} recipes:`);
    recipes.rows.forEach(r => {
      console.log(`  - Recipe ID: ${r.id}, Product: ${r.product_id}`);
    });
    
    console.log('\nStep 2: Checking recipe items for each recipe...');
    for (const recipe of recipes.rows) {
      const items = await pool.query(
        `SELECT ri.ingredient_id, ri.quantity, i.name as ingredient_name
         FROM inventory_recipe_items ri
         JOIN inventory_ingredients i ON ri.ingredient_id = i.id
         WHERE ri.recipe_id = $1`,
        [recipe.id]
      );
      console.log(`Recipe ${recipe.id}:`);
      if (items.rows.length === 0) {
        console.log('  - No ingredients!');
      } else {
        items.rows.forEach(item => {
          console.log(`  - ${item.ingredient_name}: ${item.quantity}`);
        });
      }
    }
    
    console.log('\nStep 3: Checking delivery hub products...');
    const products = await pool.query(
      `SELECT id, title, recipe_id, store_id
       FROM delivery_hub_products
       LIMIT 20`
    );
    console.log('Products:');
    products.rows.forEach(p => {
      console.log(`  - ${p.title}: recipe_id = ${p.recipe_id}, store_id = ${p.store_id}`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkJuiceRecipe();
