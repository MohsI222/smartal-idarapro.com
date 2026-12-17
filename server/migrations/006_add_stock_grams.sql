-- Migration 006: Add stock_grams column for gram-based inventory tracking
-- This allows selling by gram/kilogram while maintaining piece-based inventory

-- Check if column exists, add if not
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 
        FROM information_schema.columns 
        WHERE table_name = 'inventory_products' 
        AND column_name = 'stock_grams'
    ) THEN
        ALTER TABLE inventory_products 
        ADD COLUMN stock_grams DOUBLE PRECISION NOT NULL DEFAULT 0;
        
        RAISE NOTICE 'Column stock_grams added successfully';
    ELSE
        RAISE NOTICE 'Column stock_grams already exists';
    END IF;
END $$;

-- Initialize stock_grams based on existing stock_pieces and weight_grams
UPDATE inventory_products 
SET stock_grams = stock_pieces * COALESCE(weight_grams, 0)
WHERE stock_grams = 0 AND stock_pieces > 0 AND weight_grams > 0;
