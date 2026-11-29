import { getPool } from '../server/db.ts';

async function recreateAffiliateTransactions() {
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

    // Get completed orders from this delivery_hub_store
    const orders = await pool.query(`
      SELECT id, total, created_at
      FROM delivery_hub_orders
      WHERE store_id = $1 AND status = 'completed'
    `, [vs.delivery_hub_store_id]);

    console.log(`Found ${orders.rows.length} completed orders`);

    // Delete existing transactions for this vendor store
    await pool.query(`DELETE FROM affiliate_transactions WHERE store_id = $1`, [vs.id]);
    console.log('Deleted existing transactions');

    // Create new transactions for each order
    let totalPlatform = 0;
    let totalStore = 0;

    for (const order of orders.rows) {
      const orderAmount = parseFloat(order.total);
      const platformCommission = orderAmount * 0.10; // 10%
      const storeCommission = orderAmount - platformCommission;

      const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      await pool.query(`
        INSERT INTO affiliate_transactions (id, store_id, transaction_type, amount, commission_amount, platform_commission, store_commission, status, created_at, updated_at)
        VALUES ($1, $2, 'sale', $3, $4, $5, $6, 'approved', $7, NOW())
      `, [transactionId, vs.id, orderAmount, platformCommission, platformCommission, storeCommission, order.created_at]);

      totalPlatform += platformCommission;
      totalStore += storeCommission;
    }

    console.log(`Created ${orders.rows.length} transactions`);
    console.log(`Total platform earnings: ${totalPlatform}`);
    console.log(`Total store earnings: ${totalStore}`);

    // Update vendor store earnings
    await pool.query(`
      UPDATE vendor_stores
      SET platform_earnings = $1,
          store_earnings = $2
      WHERE id = $3
    `, [totalPlatform, totalStore, vs.id]);

    console.log('✅ Updated vendor store earnings');

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

recreateAffiliateTransactions();
