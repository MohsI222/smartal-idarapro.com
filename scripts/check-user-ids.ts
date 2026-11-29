import { getPool } from '../server/db.ts';

async function checkUserIds() {
  try {
    const pool = getPool();

    console.log('Step 1: delivery_hub_stores user_ids...');
    const storeUserIds = await pool.query(`
      SELECT DISTINCT user_id FROM delivery_hub_stores
    `);
    console.log('Store user_ids:', storeUserIds.rows.map(r => r.user_id));

    console.log('\nStep 2: users table ids...');
    const userIds = await pool.query(`
      SELECT id, name, email, role FROM users WHERE role != 'superadmin' LIMIT 5
    `);
    console.log('User ids:', userIds.rows.map(r => ({ id: r.id, name: r.name, email: r.email })));

    console.log('\nStep 3: Check if store user_ids exist in users...');
    for (const store of storeUserIds.rows) {
      const exists = await pool.query('SELECT name FROM users WHERE id = $1', [store.user_id]);
      console.log(`User ${store.user_id} exists: ${exists.rows.length > 0 ? exists.rows[0].name : 'NO'}`);
    }

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkUserIds();
