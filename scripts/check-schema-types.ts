import { getPool } from '../server/db.ts';

async function checkSchema() {
  try {
    const pool = getPool();
    const result = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name IN ('delivery_hub_stores', 'delivery_hub_orders', 'users')
      AND column_name IN ('id', 'user_id', 'store_id')
      ORDER BY table_name, column_name
    `);
    console.log(JSON.stringify(result.rows, null, 2));
    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkSchema();
