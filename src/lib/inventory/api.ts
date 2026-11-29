// Advanced Inventory API Functions
import type {
  InventoryIngredient,
  InventoryRecipe,
  InventoryStockMovement,
  InventoryStockAlert,
  InventoryUnit,
  CreateIngredientInput,
  UpdateIngredientInput,
  CreateRecipeInput,
  UpdateRecipeInput,
  StockMovementInput,
  InventoryDashboardStats,
  RecipeCostResult,
} from './types';

const API_BASE = '/api/inventory';

// ============================================================
// HELPER FUNCTIONS
// ============================================================

async function api<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('idara_token');
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options?.headers,
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error || 'API request failed');
  }

  return response.json();
}

// ============================================================
// UNITS OF MEASUREMENT
// ============================================================

export async function fetchUnits(): Promise<InventoryUnit[]> {
  return api<InventoryUnit[]>('/units');
}

// ============================================================
// DASHBOARD STATS
// ============================================================

export async function fetchStats(): Promise<InventoryDashboardStats> {
  return api<InventoryDashboardStats>('/dashboard/stats');
}

// ============================================================
// INGREDIENTS (CRUD)
// ============================================================

export async function fetchIngredients(): Promise<InventoryIngredient[]> {
  return api<InventoryIngredient[]>('/ingredients');
}

export async function fetchIngredient(id: string): Promise<InventoryIngredient> {
  return api<InventoryIngredient>(`/ingredients/${id}`);
}

export async function createIngredient(input: CreateIngredientInput): Promise<InventoryIngredient> {
  return api<InventoryIngredient>('/ingredients', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateIngredient(input: UpdateIngredientInput): Promise<InventoryIngredient> {
  return api<InventoryIngredient>(`/ingredients/${input.id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteIngredient(id: string): Promise<void> {
  return api<void>(`/ingredients/${id}`, {
    method: 'DELETE',
  });
}

export async function adjustStock(
  ingredientId: string,
  quantity: number,
  reason?: string
): Promise<InventoryIngredient> {
  return api<InventoryIngredient>(`/ingredients/${ingredientId}/adjust`, {
    method: 'POST',
    body: JSON.stringify({ quantity, reason }),
  });
}

// ============================================================
// RECIPES (CRUD)
// ============================================================

export async function fetchRecipes(): Promise<InventoryRecipe[]> {
  return api<InventoryRecipe[]>('/recipes');
}

export async function fetchRecipe(id: string): Promise<InventoryRecipe> {
  return api<InventoryRecipe>(`/recipes/${id}`);
}

export async function fetchRecipeByProductId(productId: string): Promise<InventoryRecipe | null> {
  try {
    return await api<InventoryRecipe>(`/recipes/by-product/${productId}`);
  } catch {
    return null;
  }
}

export async function createRecipe(input: CreateRecipeInput): Promise<InventoryRecipe> {
  return api<InventoryRecipe>('/recipes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateRecipe(input: UpdateRecipeInput): Promise<InventoryRecipe> {
  return api<InventoryRecipe>(`/recipes/${input.id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteRecipe(id: string): Promise<void> {
  return api<void>(`/recipes/${id}`, {
    method: 'DELETE',
  });
}

export async function calculateRecipeCost(recipeId: string): Promise<RecipeCostResult> {
  return api<RecipeCostResult>(`/recipes/${recipeId}/cost`);
}

// ============================================================
// STOCK MOVEMENTS
// ============================================================

export async function fetchStockMovements(
  ingredientId?: string,
  limit = 50
): Promise<InventoryStockMovement[]> {
  const params = new URLSearchParams();
  if (ingredientId) params.append('ingredient_id', ingredientId);
  params.append('limit', limit.toString());
  return api<InventoryStockMovement[]>(`/stock-movements?${params}`);
}

export async function createStockMovement(input: StockMovementInput): Promise<InventoryStockMovement> {
  return api<InventoryStockMovement>('/stock-movements', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteStockMovement(id: string): Promise<void> {
  return api<void>(`/stock-movements/${id}`, {
    method: 'DELETE',
  });
}

// ============================================================
// STOCK ALERTS
// ============================================================

export async function fetchStockAlerts(resolved = false): Promise<InventoryStockAlert[]> {
  return api<InventoryStockAlert[]>(`/stock-alerts?resolved=${resolved}`);
}

export async function resolveAlert(alertId: string): Promise<void> {
  return api<void>(`/stock-alerts/${alertId}/resolve`, {
    method: 'POST',
  });
}

// ============================================================
// DASHBOARD STATS
// ============================================================

export async function fetchDashboardStats(): Promise<InventoryDashboardStats> {
  return api<InventoryDashboardStats>('/dashboard/stats');
}

// ============================================================
// AUTOMATIC STOCK DEDUCTION (For Orders)
// ============================================================

export async function deductStockForOrder(orderId: string): Promise<void> {
  return api<void>(`/orders/${orderId}/deduct-stock`, {
    method: 'POST',
  });
}

// ============================================================
// EXPORT FUNCTIONS
// ============================================================

export async function exportIngredientsToExcel(): Promise<Blob> {
  const response = await fetch(`${API_BASE}/ingredients/export/excel`, {
    headers: {
      Authorization: `Bearer ${localStorage.getItem('idara_token')}`,
    },
  });

  if (!response.ok) {
    throw new Error('Failed to export ingredients');
  }

  return response.blob();
}

export async function exportStockMovementsToExcel(): Promise<Blob> {
  const response = await fetch(`${API_BASE}/stock-movements/export/excel`, {
    headers: {
      Authorization: `Bearer ${localStorage.getItem('idara_token')}`,
    },
  });

  if (!response.ok) {
    throw new Error('Failed to export stock movements');
  }

  return response.blob();
}
