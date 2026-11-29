import { getPool } from '../server/db.ts';

async function addCommissionFields() {
  try {
    const pool = getPool();
    
    console.log('Adding commission fields to vendor_stores...');
    
    // Add commission_type field
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS commission_type TEXT DEFAULT 'percentage'
    `);
    console.log('✅ Added commission_type field');
    
    // Add commission_fixed_amount field
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS commission_fixed_amount DOUBLE PRECISION DEFAULT 0
    `);
    console.log('✅ Added commission_fixed_amount field');
    
    // Add per_unit_commission field
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS per_unit_commission DOUBLE PRECISION DEFAULT 0
    `);
    console.log('✅ Added per_unit_commission field');
    
    // Add platform_earnings field (track total platform earnings per store)
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS platform_earnings DOUBLE PRECISION DEFAULT 0
    `);
    console.log('✅ Added platform_earnings field');
    
    // Add store_earnings field (track total store earnings)
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS store_earnings DOUBLE PRECISION DEFAULT 0
    `);
    console.log('✅ Added store_earnings field');
    
    await pool.end();
    console.log('\n✅ All commission fields added successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

addCommissionFields();
