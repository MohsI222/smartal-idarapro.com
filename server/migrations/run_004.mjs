// Migration script to add recipe_id to delivery_hub_products
import { getPool } from '../db.ts';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration() {
  try {
    const pool = getPool();
    const migrationSQL = fs.readFileSync(
      path.join(__dirname, '004_add_recipe_id_to_products.sql'),
      'utf-8'
    );

    console.log('[Migration] Running migration 004: Add recipe_id to products...');
    await pool.query(migrationSQL);
    console.log('[Migration] Migration 004 completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('[Migration] Error running migration 004:', error);
    process.exit(1);
  }
}

runMigration();
