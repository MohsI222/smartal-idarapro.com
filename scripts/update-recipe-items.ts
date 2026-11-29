import { getPool } from '../server/db.ts';

async function updateRecipeItems() {
  try {
    const pool = getPool();
    const recipeId = 'test-recipe-1795536709818';
    const tenantId = '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591';
    
    // Get current ingredients
    const ingredients = await pool.query(
      `SELECT id, name FROM inventory_ingredients WHERE tenant_id = $1`,
      [tenantId]
    );
    
    console.log('Current ingredients:', ingredients.rows);
    
    // Delete old recipe items
    await pool.query(
      `DELETE FROM inventory_recipe_items WHERE recipe_id = $1`,
      [recipeId]
    );
    
    // Create new recipe items with correct ingredient IDs
    const ingredientMap = {
      'طماطم': ingredients.rows.find(i => i.name === 'طماطم')?.id,
      'اللحم': ingredients.rows.find(i => i.name === 'اللحم')?.id,
      'السمك': ingredients.rows.find(i => i.name === 'السمك')?.id,
    };
    
    console.log('Ingredient map:', ingredientMap);
    
    if (ingredientMap['طماطم']) {
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id, optional) 
         VALUES ($1, $2, 10, $3, 0)`,
        [recipeId, ingredientMap['طماطم'], '3f41fe64-c885-4452-b364-7a4e4b04b938'] // g unit
      );
    }
    
    if (ingredientMap['اللحم']) {
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id, optional) 
         VALUES ($1, $2, 20, $3, 0)`,
        [recipeId, ingredientMap['اللحم'], '3f41fe64-c885-4452-b364-7a4e4b04b938'] // g unit
      );
    }
    
    if (ingredientMap['السمك']) {
      await pool.query(
        `INSERT INTO inventory_recipe_items (recipe_id, ingredient_id, quantity, unit_id, optional) 
         VALUES ($1, $2, 1, $3, 0)`,
        [recipeId, ingredientMap['السمك'], '3f41fe64-c885-4452-b364-7a4e4b04b938'] // g unit
      );
    }
    
    console.log('Recipe items updated successfully');
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

updateRecipeItems();
