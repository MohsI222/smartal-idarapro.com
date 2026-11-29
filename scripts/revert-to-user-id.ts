import { getPool } from '../server/db.ts';

async function revertToUserId() {
  try {
    const pool = getPool();
    
    console.log('Step 1: Reverting ingredients to user_id tenant_id...');
    // Currently all ingredients are under owner_id '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591'
    // We need to move them back to their original user_id or keep them under that owner's user_id
    
    // For lahcenm534@gmail.com (user_id: c905d8d6-dcbd-4414-8214-7300ff6c7552)
    // Keep ingredients under their user_id
    const lahcenUserId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    const ownerId = '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591';
    
    const ingResult = await pool.query(
      `UPDATE inventory_ingredients 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [lahcenUserId, ownerId]
    );
    console.log(`Reverted ${ingResult.rowCount} ingredients to user_id ${lahcenUserId}`);
    
    const recResult = await pool.query(
      `UPDATE inventory_recipes 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [lahcenUserId, ownerId]
    );
    console.log(`Reverted ${recResult.rowCount} recipes to user_id ${lahcenUserId}`);
    
    console.log('Done! Data is now isolated by user_id.');
    console.log('Each user will see only their own inventory data.');
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

revertToUserId();
