import { getPool } from '../server/db.ts';

async function checkAnalyticsData() {
  try {
    const pool = getPool();
    
    console.log('Step 1: Checking users...');
    const users = await pool.query('SELECT COUNT(*) as count FROM users WHERE role != \'superadmin\'');
    console.log(`  Total users (excluding superadmin): ${users.rows[0].count}`);
    
    console.log('\nStep 2: Checking delivery_hub_stores...');
    const stores = await pool.query('SELECT COUNT(*) as count FROM delivery_hub_stores WHERE is_active = true');
    console.log(`  Active delivery hub stores: ${stores.rows[0].count}`);
    
    console.log('\nStep 3: Checking delivery_hub_orders (completed)...');
    const orders = await pool.query('SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as total FROM delivery_hub_orders WHERE status = \'completed\'');
    console.log(`  Completed orders: ${orders.rows[0].count}`);
    console.log(`  Total sales amount: ${orders.rows[0].total}`);
    
    console.log('\nStep 4: Checking vendor_stores...');
    const vendorStores = await pool.query('SELECT COUNT(*) as count FROM vendor_stores WHERE is_active = 1');
    console.log(`  Active vendor stores: ${vendorStores.rows[0].count}`);
    
    console.log('\nStep 5: Checking affiliate_transactions...');
    const transactions = await pool.query('SELECT COUNT(*) as count FROM affiliate_transactions');
    console.log(`  Total transactions: ${transactions.rows[0].count}`);
    
    console.log('\nStep 6: Sample delivery hub stores...');
    const dhStores = await pool.query('SELECT id, user_id, name, slug FROM delivery_hub_stores LIMIT 5');
    console.log('  Delivery Hub Stores:');
    dhStores.rows.forEach(s => {
      console.log(`    - ${s.name} (${s.slug}) - user_id: ${s.user_id}`);
    });
    
    console.log('\nStep 7: Sample users...');
    const sampleUsers = await pool.query('SELECT id, name, email, role FROM users WHERE role != \'superadmin\' LIMIT 5');
    console.log('  Users:');
    sampleUsers.rows.forEach(u => {
      console.log(`    - ${u.name} (${u.email}) - role: ${u.role}`);
    });
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkAnalyticsData();
