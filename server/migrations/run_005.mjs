import { readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const sql = readFileSync(join(__dirname, '005_add_weight_grams.sql'), 'utf-8');
console.log('[Migration 005] Adding weight_grams column to inventory_products');
console.log(sql);
