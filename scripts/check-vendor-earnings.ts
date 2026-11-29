import { getPool } from '../server/db.ts';

async function checkVendorEarnings() {
  try {
    const pool = getPool();

    const vendorStore = await pool.query(`
      SELECT * FROM vendor_stores WHERE delivery_hub_store_id IS NOT NULL LIMIT 1
    `);

    if (vendorStore.rows.length === 0) {
      console.log('No vendor store found');
      process.exit(0);
    }

    const vs = vendorStore.rows[0];
    console.log('Vendor Store:', vs.store_name);
    console.log('Platform earnings:', vs.platform_earnings);
    console.log('Store earnings:', vs.store_earnings);

    const transactions = await pool.query(`
      SELECT SUM(platform_commission) as total_platform, SUM(store_commission) as total_store
      FROM affiliate_transactions
      WHERE store_id = $1
    `, [vs.id]);

    console.log('Transactions - Platform:', transactions.rows[0].total_platform);
    console.log('Transactions - Store:', transactions.rows[0].total_store);

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkVendorEarnings();
