import { getPool } from '../server/db.ts';

async function fixRecipeUserId() {
  try {
    const pool = getPool();
    
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552'; // lahcenm534@gmail.com
    const ownerId = '8c2fd66e-6f57-4a2c-8e10-eb5055cd591';
    
    console.log('Step 1: Moving recipes from owner_id to user_id...');
    const recResult = await pool.query(
      `UPDATE inventory_recipes 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [userId, ownerId]
    );
    console.log(`Updated ${recResult.rowCount} recipes`);
    
    console.log('Step 2: Moving ingredients from owner_id to user_id...');
    const ingResult = await pool.query(
      `UPDATE inventory_ingredients 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [userId, ownerId]
    );
    console.log(`Updated ${ingResult.rowCount} ingredients`);
    
    console.log('Step 3: Moving stock movements from owner_id to user_id...');
    const movResult = await pool.query(
      `UPDATE inventory_stock_movements 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [userId, ownerId]
    );
    console.log(`Updated ${movResult.rowCount} stock movements`);
    
    console.log('Step 4: Moving stock alerts from owner_id to user_id...');
    const alertResult = await pool.query(
      `UPDATE inventory_stock_alerts 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [userId, ownerId]
    );
    console.log(`Updated ${alertResult.rowCount} stock alerts`);
    
    console.log('Done! All inventory data now uses user_id for proper isolation.');
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixRecipeUserId();
