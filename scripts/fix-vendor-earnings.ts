import { getPool } from '../server/db.ts';

async function fixVendorEarnings() {
  try {
    const pool = getPool();

    const vendorStore = await pool.query(`
      SELECT id FROM vendor_stores WHERE delivery_hub_store_id IS NOT NULL LIMIT 1
    `);

    if (vendorStore.rows.length === 0) {
      console.log('No vendor store found');
      process.exit(0);
    }

    const vs = vendorStore.rows[0];
    console.log(`Fixing earnings for vendor store: ${vs.id}`);

    // Recalculate earnings from all transactions
    const earnings = await pool.query(`
      SELECT 
        COALESCE(SUM(platform_commission), 0) as total_platform,
        COALESCE(SUM(store_commission), 0) as total_store
      FROM affiliate_transactions
      WHERE store_id = $1
    `, [vs.id]);

    console.log('Calculated earnings:', earnings.rows[0]);

    // Update vendor store
    await pool.query(`
      UPDATE vendor_stores
      SET platform_earnings = $1,
          store_earnings = $2,
          updated_at = NOW()
      WHERE id = $3
    `, [earnings.rows[0].total_platform, earnings.rows[0].total_store, vs.id]);

    console.log('✅ Fixed vendor store earnings');

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

fixVendorEarnings();
