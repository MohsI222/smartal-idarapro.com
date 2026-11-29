-- Fix barcode unique constraint to be tenant-aware
-- Previously barcode was globally unique, now it should be unique per tenant

-- Step 1: Drop the existing unique constraint on barcode
ALTER TABLE inventory_ingredients DROP CONSTRAINT IF EXISTS inventory_ingredients_barcode_key;

-- Step 2: Create a composite unique constraint (barcode + tenant_id)
-- This allows the same barcode to exist in different tenants
ALTER TABLE inventory_ingredients 
ADD CONSTRAINT inventory_ingredients_barcode_tenant_unique 
UNIQUE (barcode, tenant_id);

-- Note: This allows NULL barcodes (multiple ingredients without barcode per tenant)
-- If you want to enforce barcode presence, add NOT NULL to barcode column
