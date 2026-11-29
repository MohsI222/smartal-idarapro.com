import { getPool } from '../server/db.ts';

async function listAllIngredients() {
  try {
    const pool = getPool();
    const userId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    
    const ingredients = await pool.query(
      `SELECT id, name FROM inventory_ingredients WHERE tenant_id = $1`,
      [userId]
    );
    
    console.log('All ingredients:');
    ingredients.rows.forEach(ing => {
      console.log(`  - ${ing.name} (ID: ${ing.id})`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

listAllIngredients();
