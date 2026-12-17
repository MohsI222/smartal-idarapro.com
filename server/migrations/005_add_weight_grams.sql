-- Add weight_grams column to inventory_products
-- This allows tracking product weight in grams for better inventory management

ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS weight_grams DOUBLE PRECISION NOT NULL DEFAULT 0;
