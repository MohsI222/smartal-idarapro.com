import { getPool } from '../server/db.ts';

async function createVendorStore() {
  try {
    const pool = getPool();
    
    // Get a user to create vendor store for
    const user = await pool.query(`
      SELECT id, name, email FROM users 
      WHERE role != 'superadmin' 
      LIMIT 1
    `);
    
    if (user.rows.length === 0) {
      console.log('No users found');
      process.exit(1);
    }
    
    const userId = user.rows[0].id;
    const userName = user.rows[0].name;
    const userEmail = user.rows[0].email;
    
    console.log(`Creating vendor store for: ${userName} (${userEmail})`);
    
    // Check if vendor store already exists
    const existing = await pool.query(`
      SELECT id FROM vendor_stores WHERE user_id = $1
    `, [userId]);
    
    if (existing.rows.length > 0) {
      console.log('Vendor store already exists for this user');
      process.exit(0);
    }
    
    // Create vendor store
    const storeId = `vs-${Date.now()}`;
    const referralCode = `REF-${Math.random().toString(36).substr(2, 8).toUpperCase()}`;
    
    await pool.query(`
      INSERT INTO vendor_stores (id, user_id, store_name, store_url, referral_code, commission_rate, commission_type, is_active, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, 10.0, 'percentage', 1, NOW(), NOW())
    `, [storeId, userId, `${userName}'s Store`, null, referralCode]);
    
    console.log(`✅ Vendor store created successfully!`);
    console.log(`   Store ID: ${storeId}`);
    console.log(`   Referral Code: ${referralCode}`);
    console.log(`   Commission: 10% (percentage)`);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

createVendorStore();
