// Advanced Inventory, BOM & Add-ons Module - TypeScript Types

// ============================================================
// Units of Measurement
// ============================================================
export interface InventoryUnit {
  id: string;
  code: string; // unit, kg, g, L, ml
  name_ar: string;
  name_en: string;
  name_fr: string;
  name_es: string;
  base_unit_id?: string | null;
  conversion_factor: number;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

// ============================================================
// Ingredients (Raw Materials)
// ============================================================
export interface InventoryIngredient {
  id: string;
  tenant_id: string;
  name: string;
  barcode?: string | null;
  unit_id: string;
  current_stock: number;
  min_stock_threshold: number;
  max_stock_threshold?: number | null;
  cost_per_unit: number;
  supplier?: string | null;
  location?: string | null;
  category?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Joined fields
  unit?: InventoryUnit;
  stock_status?: 'in_stock' | 'low_stock' | 'out_of_stock';
}

// ============================================================
// Recipes (For Composite Products/Dishes)
// ============================================================
export interface InventoryRecipe {
  id: string;
  tenant_id: string;
  product_id: string;
  product_name: string;
  description?: string | null;
  serves: number;
  total_cost: number;
  preparation_time?: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Joined fields
  items?: InventoryRecipeItem[];
}

// ============================================================
// Recipe Items (Ingredients in each recipe)
// ============================================================
export interface InventoryRecipeItem {
  id: string;
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  unit_id: string;
  optional: boolean;
  created_at: string;
  // Joined fields
  ingredient?: InventoryIngredient;
  unit?: InventoryUnit;
}

// ============================================================
// Stock Movements (Track all stock changes)
// ============================================================
export type StockMovementType = 'deduction' | 'addition' | 'adjustment' | 'return' | 'waste';
export type StockMovementReference = 'order' | 'purchase' | 'manual' | 'production' | 'return';

export interface InventoryStockMovement {
  id: string;
  tenant_id: string;
  ingredient_id: string;
  movement_type: StockMovementType;
  quantity: number; // Positive for additions, negative for deductions
  unit_id: string;
  reference_type?: StockMovementReference | null;
  reference_id?: string | null;
  reason?: string | null;
  previous_stock: number;
  new_stock: number;
  performed_by?: string | null;
  created_at: string;
  // Joined fields
  ingredient?: InventoryIngredient;
  unit?: InventoryUnit;
}

// ============================================================
// Stock Alerts
// ============================================================
export type StockAlertType = 'out_of_stock' | 'low_stock' | 'expired';

export interface InventoryStockAlert {
  id: string;
  tenant_id: string;
  ingredient_id: string;
  alert_type: StockAlertType;
  current_stock: number;
  threshold: number;
  is_resolved: boolean;
  resolved_at?: string | null;
  created_at: string;
  // Joined fields
  ingredient?: InventoryIngredient;
}

// ============================================================
// API Request/Response Types
// ============================================================

// Create Ingredient
export interface CreateIngredientInput {
  name: string;
  barcode?: string;
  unit_id: string;
  current_stock?: number;
  min_stock_threshold?: number;
  max_stock_threshold?: number;
  cost_per_unit?: number;
  supplier?: string;
  location?: string;
  category?: string;
}

// Update Ingredient
export interface UpdateIngredientInput extends Partial<CreateIngredientInput> {
  id: string;
}

// Create Recipe
export interface CreateRecipeInput {
  product_id: string;
  product_name: string;
  description?: string;
  serves?: number;
  preparation_time?: number;
  items: Omit<InventoryRecipeItem, 'id' | 'recipe_id' | 'created_at' | 'ingredient' | 'unit'>[];
}

// Update Recipe
export interface UpdateRecipeInput extends Partial<CreateRecipeInput> {
  id: string;
}

// Stock Movement Input
export interface StockMovementInput {
  ingredient_id: string;
  movement_type: StockMovementType;
  quantity: number;
  unit_id: string;
  reference_type?: StockMovementReference;
  reference_id?: string;
  reason?: string;
}

// ============================================================
// Dashboard Stats
// ============================================================
export interface InventoryDashboardStats {
  total_ingredients: number;
  low_stock_count: number;
  out_of_stock_count: number;
  total_recipes: number;
}

// ============================================================
// Recipe Cost Calculation
// ============================================================
export interface RecipeCostBreakdown {
  ingredient_id: string;
  ingredient_name: string;
  quantity: number;
  unit: string;
  cost_per_unit: number;
  total_cost: number;
}

export interface RecipeCostResult {
  recipe_id: string;
  recipe_name: string;
  serves: number;
  cost_per_serving: number;
  total_cost: number;
  breakdown: RecipeCostBreakdown[];
}
