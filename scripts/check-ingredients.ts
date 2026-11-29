import { getPool } from '../server/db.ts';

async function checkIngredients() {
  try {
    const pool = getPool();
    
    // Check current ingredients
    const result = await pool.query(
      `SELECT id, tenant_id, name, barcode FROM inventory_ingredients ORDER BY tenant_id, name`
    );
    
    console.log('Current ingredients:');
    result.rows.forEach(row => {
      console.log(`  ${row.tenant_id} | ${row.name} | barcode: ${row.barcode}`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkIngredients();
