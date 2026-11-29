import { getPool } from '../server/db.ts';

async function updateAffiliateTransactions() {
  try {
    const pool = getPool();

    // Get vendor store with delivery_hub_store_id
    const vendorStore = await pool.query(`
      SELECT id, delivery_hub_store_id FROM vendor_stores
      WHERE delivery_hub_store_id IS NOT NULL
      LIMIT 1
    `);

    if (vendorStore.rows.length === 0) {
      console.log('No vendor store with delivery_hub_store_id found');
      process.exit(0);
    }

    const vs = vendorStore.rows[0];
    console.log(`Vendor store: ${vs.id}, Delivery hub store: ${vs.delivery_hub_store_id}`);

    // Update affiliate_transactions for orders from this delivery_hub_store
    const result = await pool.query(`
      UPDATE affiliate_transactions
      SET store_id = $1
      WHERE store_id IS NULL
      AND EXISTS (
        SELECT 1 FROM delivery_hub_orders dho
        WHERE dho.id = affiliate_transactions.order_id
        AND dho.store_id = $2
      )
    `, [vs.id, vs.delivery_hub_store_id]);

    console.log(`Updated ${result.rowCount} affiliate_transactions`);

    // Update vendor store earnings
    const earnings = await pool.query(`
      SELECT 
        COALESCE(SUM(platform_commission), 0) as platform_total,
        COALESCE(SUM(store_commission), 0) as store_total
      FROM affiliate_transactions
      WHERE store_id = $1
    `, [vs.id]);

    await pool.query(`
      UPDATE vendor_stores
      SET platform_earnings = $1,
          store_earnings = $2
      WHERE id = $3
    `, [earnings.rows[0].platform_total, earnings.rows[0].store_total, vs.id]);

    console.log(`Updated earnings: Platform=${earnings.rows[0].platform_total}, Store=${earnings.rows[0].store_total}`);

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

updateAffiliateTransactions();
