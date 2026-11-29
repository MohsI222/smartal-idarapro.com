import { getPool } from '../server/db.ts';

async function calculateMissingCommissions() {
  try {
    const pool = getPool();

    // Get vendor store
    const vendorStore = await pool.query(`
      SELECT id, delivery_hub_store_id, commission_type, commission_fixed_amount, commission_rate
      FROM vendor_stores
      WHERE delivery_hub_store_id IS NOT NULL
      LIMIT 1
    `);

    if (vendorStore.rows.length === 0) {
      console.log('No vendor store with delivery_hub_store_id found');
      process.exit(0);
    }

    const vs = vendorStore.rows[0];
    console.log(`Vendor store: ${vs.id}`);
    console.log(`Delivery hub store: ${vs.delivery_hub_store_id}`);
    console.log(`Commission type: ${vs.commission_type}`);

    // Get all completed orders from this delivery_hub_store
    const orders = await pool.query(`
      SELECT id, total, created_at
      FROM delivery_hub_orders
      WHERE store_id = $1 AND status = 'completed'
      ORDER BY created_at DESC
    `, [vs.delivery_hub_store_id]);

    console.log(`Found ${orders.rows.length} completed orders`);

    // Get existing transaction IDs
    const existingTx = await pool.query(`
      SELECT id FROM affiliate_transactions WHERE store_id = $1
    `, [vs.id]);
    const existingTxIds = new Set(existingTx.rows.map(r => r.id));

    console.log(`Existing transactions: ${existingTxIds.size}`);

    // Create transactions for orders that don't have them
    let createdCount = 0;
    let totalPlatform = 0;
    let totalStore = 0;

    for (const order of orders.rows) {
      // Check if this order already has a transaction
      const existingOrderTx = await pool.query(`
        SELECT id FROM affiliate_transactions
        WHERE store_id = $1
        AND created_at = $2
      `, [vs.id, order.created_at]);

      if (existingOrderTx.rows.length > 0) {
        console.log(`Order ${order.id} already has transaction`);
        continue;
      }

      const orderAmount = parseFloat(order.total);
      let platformCommission = 0;
      let storeCommission = orderAmount;

      // Calculate commission based on type
      if (vs.commission_type === 'fixed_per_sale') {
        platformCommission = vs.commission_fixed_amount || 0;
        storeCommission = orderAmount - platformCommission;
      } else if (vs.commission_type === 'percentage') {
        platformCommission = orderAmount * ((vs.commission_rate || 10) / 100);
        storeCommission = orderAmount - platformCommission;
      } else if (vs.commission_type === 'exempt') {
        platformCommission = 0;
        storeCommission = orderAmount;
      }

      const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      await pool.query(`
        INSERT INTO affiliate_transactions (id, store_id, transaction_type, amount, commission_amount, platform_commission, store_commission, status, created_at, updated_at)
        VALUES ($1, $2, 'sale', $3, $4, $5, $6, 'approved', $7, NOW())
      `, [transactionId, vs.id, orderAmount, platformCommission, platformCommission, storeCommission, order.created_at]);

      totalPlatform += platformCommission;
      totalStore += storeCommission;
      createdCount++;
      console.log(`Created transaction for order ${order.id}: ${orderAmount} DH, comm: ${platformCommission} DH`);
    }

    console.log(`Created ${createdCount} new transactions`);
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

calculateMissingCommissions();
