import { getPool } from '../server/db.ts';

async function checkSchema() {
  try {
    const pool = getPool();
    const result = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'affiliate_transactions'
      ORDER BY ordinal_position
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
