import { getPool } from '../server/db.ts';

async function fixRecipeTenant() {
  try {
    const pool = getPool();
    const productId = '00000000-0000-0000-0000-000000000002';
    const correctTenantId = '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591'; // Owner ID used by orders
    
    console.log('Updating recipe tenant_id to match owner_id...');
    
    // Update all recipes for this product to use the correct tenant_id
    const result = await pool.query(
      `UPDATE inventory_recipes 
       SET tenant_id = $1 
       WHERE product_id = $2`,
      [correctTenantId, productId]
    );
    
    console.log(`Updated ${result.rowCount} recipes`);
    
    // Verify the update
    const recipes = await pool.query(
      `SELECT id, tenant_id, product_id, product_name FROM inventory_recipes WHERE product_id = $1`,
      [productId]
    );
    
    console.log('Recipes after update:', recipes.rows);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixRecipeTenant();
