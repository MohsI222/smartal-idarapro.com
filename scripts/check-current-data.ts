import { getPool } from '../server/db.ts';

async function checkCurrentData() {
  try {
    const pool = getPool();

    console.log('Step 1: affiliate_transactions...');
    const transactions = await pool.query('SELECT * FROM affiliate_transactions LIMIT 10');
    console.log(`Total: ${transactions.rows.length}`);
    console.log(JSON.stringify(transactions.rows, null, 2));

    console.log('\nStep 2: vendor_stores...');
    const vendorStores = await pool.query('SELECT * FROM vendor_stores');
    console.log(`Total: ${vendorStores.rows.length}`);
    console.log(JSON.stringify(vendorStores.rows, null, 2));

    console.log('\nStep 3: delivery_hub_orders (completed)...');
    const orders = await pool.query(`
      SELECT id, store_id, status, total 
      FROM delivery_hub_orders 
      WHERE status = 'completed' 
      AND store_id = '8980e230-1480-4dc0-9410-57f32bd758f0'
    `);
    console.log(`Total: ${orders.rows.length}`);
    console.log(JSON.stringify(orders.rows, null, 2));

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkCurrentData();
