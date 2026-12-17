import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Read the migration SQL
const migrationPath = join(__dirname, '006_add_stock_grams.sql');
const migrationSQL = readFileSync(migrationPath, 'utf-8');

console.log('[Migration 006] Running: Add stock_grams column for gram-based inventory tracking');

// This will be executed by the main server
// The SQL contains idempotent checks
export const migrationSQL_006 = migrationSQL;
