import { getPool } from '../server/db.ts';

async function updateIngredientsTenant() {
  try {
    const pool = getPool();
    const correctTenantId = '8c2fd66e-6f57-4a2c-8e10-e7b5055cd591'; // Owner ID used by orders
    const oldTenantId = 'c905d8d6-dcbd-4414-8214-7300ff6c7552';
    
    console.log('Updating ingredients tenant_id and barcodes...');
    
    // First, update barcodes to avoid conflicts
    await pool.query(
      `UPDATE inventory_ingredients 
       SET barcode = 'ing-' || id 
       WHERE tenant_id = $1 AND barcode IS NOT NULL`,
      [oldTenantId]
    );
    
    // Then update tenant_id
    const result = await pool.query(
      `UPDATE inventory_ingredients 
       SET tenant_id = $1 
       WHERE tenant_id = $2`,
      [correctTenantId, oldTenantId]
    );
    
    console.log(`Updated ${result.rowCount} ingredients`);
    
    // Verify the update
    const ingredients = await pool.query(
      `SELECT id, tenant_id, name, barcode FROM inventory_ingredients WHERE tenant_id = $1`,
      [correctTenantId]
    );
    
    console.log('Ingredients after update:');
    ingredients.rows.forEach(row => {
      console.log(`  ${row.name} | barcode: ${row.barcode}`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

updateIngredientsTenant();
