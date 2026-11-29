import { getPool } from '../server/db.ts';

async function checkAffiliateTransactions() {
  try {
    const pool = getPool();

    console.log('Step 1: Check affiliate_transactions table...');
    const transactions = await pool.query('SELECT * FROM affiliate_transactions LIMIT 10');
    console.log(`Total transactions: ${transactions.rows.length}`);
    console.log(JSON.stringify(transactions.rows, null, 2));

    console.log('\nStep 2: Check vendor_stores...');
    const vendorStores = await pool.query('SELECT id, store_name, user_id FROM vendor_stores');
    console.log(`Total vendor stores: ${vendorStores.rows.length}`);
    console.log(JSON.stringify(vendorStores.rows, null, 2));

    console.log('\nStep 3: Check delivery_hub_orders with user_id in vendor_stores...');
    const orders = await pool.query(`
      SELECT dho.id, dho.store_id, dho.status, dho.total, dho.created_at
      FROM delivery_hub_orders dho
      WHERE dho.status = 'completed'
      AND dho.store_id IN (SELECT id FROM delivery_hub_stores WHERE user_id IN (SELECT user_id FROM vendor_stores))
      LIMIT 5
    `);
    console.log(`Matching orders: ${orders.rows.length}`);
    console.log(JSON.stringify(orders.rows, null, 2));

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkAffiliateTransactions();
