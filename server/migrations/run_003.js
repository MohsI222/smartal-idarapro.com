import { Pool } from 'pg';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || process.env.DIRECT_URL
});

async function runMigration() {
  try {
    const sql = readFileSync(join(__dirname, '003_fix_barcode_unique_constraint.sql'), 'utf-8');
    await pool.query(sql);
    console.log('✅ Migration completed successfully!');
    await pool.end();
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    await pool.end();
    process.exit(1);
  }
}

runMigration();
