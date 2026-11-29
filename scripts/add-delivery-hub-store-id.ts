import { getPool } from '../server/db.ts';

async function addColumn() {
  try {
    const pool = getPool();
    await pool.query(`
      ALTER TABLE vendor_stores
      ADD COLUMN IF NOT EXISTS delivery_hub_store_id TEXT
    `);
    console.log('✅ Added delivery_hub_store_id column to vendor_stores');
    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

addColumn();
