import { getPool } from '../server/db.ts';

async function createTestRecipe() {
  try {
    const pool = getPool();
    const tenantId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const productId = '00000000-0000-0000-0000-000000000002';
    
    console.log('Creating test recipe...');
    
    // 1. Create the recipe
    const recipeResult = await pool.query(
      `INSERT INTO inventory_recipes (id, tenant_id, product_id, product_name, description, serves, total_cost, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, NOW())
       RETURNING *`,
      [
        'test-recipe-' + Date.now(),
        tenantId,
        productId,
        'برجر لحم مشوي فاخر',
        'وصفة برجر لحم مشوي فاخر تحتوي على طماطم، لحم، وسمك',
        1,
        31.00
      ]
    );
    
    const recipe = recipeResult.rows[0];
    console.log('Recipe created:', recipe);
    
    // 2. Get ingredient IDs
    const ingredientsResult = await pool.query(
      `SELECT id, name FROM inventory_ingredients WHERE tenant_id = $1`,
      [tenantId]
    );
    
    console.log('Ingredients found:', ingredientsResult.rows);
    
    // 3. Get unit IDs
    const unitsResult = await pool.query(
      `SELECT id, code FROM inventory_units WHERE tenant_id = $1 OR tenant_id = 'default'`,
      [tenantId]
    );
    
    console.log('Units found:', unitsResult.rows);
    
    // Find specific ingredients and units
    const tomato = ingredientsResult.rows.find(i => i.name.includes('طماطم'));
    const meat = ingredientsResult.rows.find(i => i.name.includes('لحم'));
    const fish = ingredientsResult.rows.find(i => i.name.includes('سمك'));
    
    const unitG = unitsResult.rows.find(u => u.code === 'g');
    
    if (!tomato || !meat || !fish || !unitG) {
      console.error('Missing ingredients or units');
      console.log('tomato:', tomato);
      console.log('meat:', meat);
      console.log('fish:', fish);
      console.log('unitG:', unitG);
      process.exit(1);
    }
    
    // 4. Add recipe items
    await pool.query(
      `INSERT INTO inventory_recipe_items (id, recipe_id, ingredient_id, quantity, unit_id, optional, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, NOW())`,
      ['item-' + Date.now() + '-1', recipe.id, tomato.id, 10, unitG.id]
    );
    
    await pool.query(
      `INSERT INTO inventory_recipe_items (id, recipe_id, ingredient_id, quantity, unit_id, optional, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, NOW())`,
      ['item-' + Date.now() + '-2', recipe.id, meat.id, 20, unitG.id]
    );
    
    await pool.query(
      `INSERT INTO inventory_recipe_items (id, recipe_id, ingredient_id, quantity, unit_id, optional, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, NOW())`,
      ['item-' + Date.now() + '-3', recipe.id, fish.id, 1, unitG.id]
    );
    
    console.log('Recipe items added successfully!');
    console.log('Recipe ID:', recipe.id);
    console.log('Product ID:', productId);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

createTestRecipe();
