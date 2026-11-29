import { getPool } from '../server/db.ts';

async function finalFix() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const ownerId = '8c2fd66e-6f57-4a2c-8e10-eb5055cd591';
    
    console.log('Step 1: Updating ingredients to use owner_id as tenant_id...');
    
    // Update ingredients to use owner_id
    const ingResult = await pool.query(
      `UPDATE inventory_ingredients 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [ownerId, userId]
    );
    console.log(`Updated ${ingResult.rowCount} ingredients`);
    
    console.log('Step 2: Updating recipes to use owner_id as tenant_id...');
    
    // Update recipes to use owner_id
    const recResult = await pool.query(
      `UPDATE inventory_recipes 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [ownerId, userId]
    );
    console.log(`Updated ${recResult.rowCount} recipes`);
    
    console.log('Step 3: Creating recipe for product 00000000-0000-0000-0000-000000000004...');
    
    // Delete old recipe items for test recipe
    await pool.query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id = 'test-recipe-1795536709818'`
    );
    
    // Delete test recipe
    await pool.query(
      `DELETE FROM inventory_recipes WHERE id = 'test-recipe-1795536709818'`
    );
    
    // Create new recipe for product 00000000-0000-0000-0000-000000000004
    const newRecipeId = `recipe-${Date.now()}`;
    await pool.query(
      `INSERT INTO inventory_recipes (id, tenant_id, product_id, product_name, description, serves, total_cost, is_active)
       VALUES ($1, $2, $3, $4, $5, 1, 31, 1)`,
      [newRecipeId, ownerId, '00000000-0000-0000-0000-000000000004', 'برجر لحم مشوي فاخر', 'وصفة تجريبية']
    );
    
    // Get ingredients
    const ingredients = await pool.query(
      `SELECT id, name FROM inventory_ingredients WHERE tenant_id = $1`,
      [ownerId]
    );
    
    const ingMap = {
      'طماطم': ingredients.rows.find(i => i.name === 'طماطم')?.id,
      'اللحم': ingredients.rows.find(i => i.name === 'اللحم')?.id,
    };
    
    console.log('Ingredients found:', ingredients.rows.map(r => ({id: r.id, name: r.name})));
    
    if (ingMap['طماطم']) {
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id, optional) 
         VALUES ($1, $2, 10, $3, 0)`,
        [newRecipeId, ingMap['طماطم'], '3f41fe64-c885-4452-b364-7a4e4b04b938']
      );
    }
    
    if (ingMap['لحم']) {
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id, optional) 
         VALUES ($1, $2, 20, $3, 0)`,
        [newRecipeId, ingMap['اللحم'], '3f41fe64-c885-4452-b364-7a4e4b04b938']
      );
    }
    
    console.log('Recipe created successfully');
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

finalFix();
