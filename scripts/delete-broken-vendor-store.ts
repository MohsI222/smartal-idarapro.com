import { getPool } from '../server/db.ts';

async function deleteBrokenVendorStore() {
  try {
    const pool = getPool();

    // Delete vendor store with broken referral_code
    await pool.query("DELETE FROM vendor_stores WHERE referral_code = '{}'");

    console.log('✅ Deleted vendor store with broken referral_code');

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

deleteBrokenVendorStore();
