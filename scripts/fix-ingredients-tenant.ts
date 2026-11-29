import { getPool } from '../server/db.ts';

async function fixIngredientsTenant() {
  try {
    const pool = getPool();
    const correctTenantId = '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591'; // Owner ID used by orders
    
    console.log('Updating ingredients tenant_id to match owner_id...');
    
    // Update all ingredients to use the correct tenant_id
    const result = await pool.query(
      `UPDATE inventory_ingredients 
       SET tenant_id = $1`,
      [correctTenantId]
    );
    
    console.log(`Updated ${result.rowCount} ingredients`);
    
    // Verify the update
    const ingredients = await pool.query(
      `SELECT id, tenant_id, name FROM inventory_ingredients LIMIT 5`
    );
    
    console.log('Ingredients after update:', ingredients.rows);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixIngredientsTenant();
