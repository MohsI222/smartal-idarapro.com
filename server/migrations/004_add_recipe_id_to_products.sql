-- Add recipe_id column to delivery_hub_products
-- This allows linking products to inventory recipes for automatic stock deduction

-- Add the column if it doesn't exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'delivery_hub_products'
    AND column_name = 'recipe_id'
  ) THEN
    ALTER TABLE public.delivery_hub_products
    ADD COLUMN recipe_id TEXT REFERENCES inventory_recipes(id) ON DELETE SET NULL;

    -- Add index for faster lookups
    CREATE INDEX IF NOT EXISTS idx_delivery_hub_products_recipe
    ON public.delivery_hub_products(recipe_id);

    RAISE NOTICE 'recipe_id column added to delivery_hub_products';
  ELSE
    RAISE NOTICE 'recipe_id column already exists in delivery_hub_products';
  END IF;
END $$;
