import { getPool } from '../server/db.ts';

async function linkJuiceRecipe() {
  try {
    const pool = getPool();
    
    // Use the demo store
    const storeId = 'ae051865-74a0-4cea-b4d9-9918f66f1bc7';
    console.log(`Store ID: ${storeId}`);
    
    // Get the juice product
    const product = await pool.query(
      `SELECT id FROM delivery_hub_products 
       WHERE title = 'عصير طبيعي مثلج' 
       AND store_id = $1
       LIMIT 1`,
      [storeId]
    );
    
    if (product.rows.length === 0) {
      console.log('No juice product found');
      process.exit(1);
    }
    
    const productId = product.rows[0].id;
    console.log(`Product ID: ${productId}`);
    
    // Link to the recipe with milk and lemon
    const recipeId = 'c9d631a3-10c6-41e8-b3c5-c571f35c6a64';
    
    // First update the recipe to point to the correct product
    await pool.query(
      `UPDATE inventory_recipes 
       SET product_id = $1 
       WHERE id = $2`,
      [productId, recipeId]
    );
    
    // Then link the product to the recipe
    await pool.query(
      `UPDATE delivery_hub_products 
       SET recipe_id = $1 
       WHERE id = $2`,
      [recipeId, productId]
    );
    
    console.log(`✅ Linked product ${productId} to recipe ${recipeId}`);
    
    // Also link burger to recipe
    const burger = await pool.query(
      `SELECT id FROM delivery_hub_products 
       WHERE title = 'برجر لحم مشوي فاخر' 
       AND store_id = $1
       LIMIT 1`,
      [storeId]
    );
    
    if (burger.rows.length > 0) {
      const burgerId = burger.rows[0].id;
      const burgerRecipeId = '4b55eb37-748e-459f-9ce3-a0570889032e';
      
      await pool.query(
        `UPDATE delivery_hub_products 
         SET recipe_id = $1 
         WHERE id = $2`,
        [burgerRecipeId, burgerId]
      );
      
      console.log(`✅ Linked burger ${burgerId} to recipe ${burgerRecipeId}`);
    }
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

linkJuiceRecipe();
