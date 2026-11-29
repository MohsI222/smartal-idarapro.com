import { getPool } from '../server/db.ts';

async function checkStoresSales() {
  try {
    const pool = getPool();

    console.log('Step 1: delivery_hub_stores...');
    const stores = await pool.query(`
      SELECT id, name, user_id, is_active
      FROM delivery_hub_stores
      LIMIT 5
    `);
    console.log(JSON.stringify(stores.rows, null, 2));

    console.log('\nStep 2: delivery_hub_orders (completed)...');
    const orders = await pool.query(`
      SELECT id, store_id, status, total, created_at
      FROM delivery_hub_orders
      WHERE status = 'completed'
      LIMIT 5
    `);
    console.log(JSON.stringify(orders.rows, null, 2));

    console.log('\nStep 3: Join query...');
    const joined = await pool.query(`
      SELECT dhs.name as store_name, u.email,
             COUNT(dho.id) as sales_count,
             COALESCE(SUM(dho.total), 0) as total_revenue
      FROM delivery_hub_stores dhs
      JOIN users u ON dhs.user_id::text = u.id
      LEFT JOIN delivery_hub_orders dho ON dhs.id = dho.store_id AND dho.status = 'completed'
      WHERE u.role != 'superadmin' AND dhs.is_active = true
      GROUP BY dhs.id, dhs.name, u.email
      ORDER BY total_revenue DESC
      LIMIT 10
    `);
    console.log(JSON.stringify(joined.rows, null, 2));

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkStoresSales();
