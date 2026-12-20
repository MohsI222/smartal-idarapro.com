// Inventory Tab - Integrated in Delivery Hub
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  Package,
  AlertTriangle,
  Plus,
  Search,
  Edit,
  TrendingUp,
  ChefHat,
  History,
  Bell,
  X,
  Trash2,
  Square
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { Store } from "@/lib/deliveryHub/types";
import {
  fetchIngredients,
  fetchRecipes,
  fetchStockMovements,
  fetchStockAlerts,
  fetchUnits,
  fetchStats,
  createIngredient,
  updateIngredient,
  deleteIngredient,
  adjustStock,
  deleteRecipe,
  deleteStockMovement
} from "@/lib/inventory/api";
import type { InventoryIngredient, InventoryRecipe, InventoryStockMovement, InventoryStockAlert, InventoryUnit, CreateIngredientInput } from "@/lib/inventory/types";

interface InventoryTabProps {
  store: Store;
}

function InventoryTab({ store }: InventoryTabProps) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [recipes, setRecipes] = useState<InventoryRecipe[]>([]);
  const [stockMovements, setStockMovements] = useState<InventoryStockMovement[]>([]);
  const [alerts, setAlerts] = useState<InventoryStockAlert[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  
  // Selection states
  const [selectedIngredients, setSelectedIngredients] = useState<Set<string>>(new Set());
  const [selectedRecipes, setSelectedRecipes] = useState<Set<string>>(new Set());
  const [selectedMovements, setSelectedMovements] = useState<Set<string>>(new Set());
  
  // Dialog states
  const [isAddIngredientOpen, setIsAddIngredientOpen] = useState(false);
  const [isEditIngredientOpen, setIsEditIngredientOpen] = useState(false);
  const [recipeDialogOpen, setRecipeDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteType, setDeleteType] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [explicitDeleteIds, setExplicitDeleteIds] = useState<string[] | null>(null);
  
  // Form states
  const [newIngredient, setNewIngredient] = useState<Partial<InventoryIngredient>>({
    name: "",
    barcode: "",
    unit_id: "",
    current_stock: 0,
    min_stock_threshold: 5,
    cost_per_unit: 0,
    category: ""
  });
  
  // Stock adjustment state
  const [adjustingStock, setAdjustingStock] = useState<string | null>(null);
  const [adjustmentQuantity, setAdjustmentQuantity] = useState("");
  
  // Search state
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadData();
  }, [store.id]);

  async function loadData() {
    try {
      setLoading(true);
      const [statsData, ingredientsData, recipesData, movementsData, alertsData, unitsData] = await Promise.all([
        fetchStats(),
        fetchIngredients(),
        fetchRecipes(),
        fetchStockMovements(),
        fetchStockAlerts(),
        fetchUnits()
      ]);
      setStats(statsData);
      setIngredients(Array.isArray(ingredientsData) ? ingredientsData : []);
      setRecipes(Array.isArray(recipesData) ? recipesData : []);
      setAlerts(Array.isArray(alertsData) ? alertsData : []);
      setUnits(Array.isArray(unitsData) ? unitsData : []);
      setStockMovements(Array.isArray(movementsData) ? movementsData : []);
      
      console.log("[InventoryTab] Loaded data:", {
        ingredientsCount: Array.isArray(ingredientsData) ? ingredientsData.length : 0,
        recipesCount: Array.isArray(recipesData) ? recipesData.length : 0,
        alertsCount: Array.isArray(alertsData) ? alertsData.length : 0,
        unitsCount: Array.isArray(unitsData) ? unitsData.length : 0,
        movementsCount: Array.isArray(movementsData) ? movementsData.length : 0,
      });
      
      // Debug: show first few ingredients
      if (Array.isArray(ingredientsData) && ingredientsData.length > 0) {
        console.log("[InventoryTab] Sample ingredients:", ingredientsData.slice(0, 3));
      }
    } catch (error) {
      console.error("Error loading inventory data:", error);
      toast.error(t("inventory.loadError") || "Failed to load inventory data");
    } finally {
      setLoading(false);
    }
  }

  async function handleAddIngredient() {
    try {
      if (!newIngredient.name || !newIngredient.unit_id) {
        toast.error(t("inventory.requiredFields") || "Name and unit are required");
        return;
      }
      await createIngredient(newIngredient as CreateIngredientInput);
      toast.success(t("inventory.addedSuccess") || "Ingredient added successfully");
      setIsAddIngredientOpen(false);
      setNewIngredient({
        name: "",
        barcode: "",
        unit_id: "",
        current_stock: 0,
        min_stock_threshold: 5,
        cost_per_unit: 0,
        category: ""
      });
      loadData();
    } catch (error) {
      console.error("Error adding ingredient:", error);
      toast.error(t("inventory.addError") || "Failed to add ingredient");
    }
  }

  async function handleUpdateIngredient() {
    try {
      if (!newIngredient.id || !newIngredient.name || !newIngredient.unit_id) {
        toast.error(t("inventory.requiredFields") || "Name and unit are required");
        return;
      }
      await updateIngredient(newIngredient as CreateIngredientInput);
      toast.success(t("inventory.updatedSuccess") || "Ingredient updated successfully");
      setIsEditIngredientOpen(false);
      loadData();
    } catch (error) {
      console.error("Error updating ingredient:", error);
      toast.error(t("inventory.updateError") || "Failed to update ingredient");
    }
  }

  function openEditIngredient(ingredient: InventoryIngredient) {
    setNewIngredient({ ...ingredient });
    setIsEditIngredientOpen(true);
  }

  async function handleDeleteIngredient(id: string) {
    try {
      await deleteIngredient(id);
      toast.success(t("inventory.deletedSuccess") || "Ingredient deleted successfully");
      loadData();
    } catch (error) {
      console.error("Error deleting ingredient:", error);
      toast.error(t("inventory.deleteError") || "Failed to delete ingredient");
    }
  }

  async function handleDeleteRecipe(id: string) {
    try {
      await deleteRecipe(id);
      toast.success(t("inventory.recipeDeletedSuccess") || "Recipe deleted successfully");
      loadData();
    } catch (error) {
      console.error("Error deleting recipe:", error);
      toast.error(t("inventory.recipeDeleteError") || "Failed to delete recipe");
    }
  }

  async function handleDeleteStockMovement(id: string) {
    try {
      await deleteStockMovement(id);
      toast.success(t("inventory.movementDeletedSuccess") || "Movement deleted successfully");
      loadData();
    } catch (error) {
      console.error("Error deleting movement:", error);
      toast.error(t("inventory.movementDeleteError") || "Failed to delete movement");
    }
  }

  async function handleBulkDelete(type: 'ingredients' | 'recipes' | 'movements', explicitIds?: string[]) {
    try {
      const selectedSet = explicitIds ? new Set(explicitIds) : 
                          type === 'ingredients' ? selectedIngredients : 
                          type === 'recipes' ? selectedRecipes : selectedMovements;
      
      if (selectedSet.size === 0) return;
      
      for (const id of selectedSet) {
        if (type === 'ingredients') await deleteIngredient(id);
        else if (type === 'recipes') await deleteRecipe(id);
        else if (type === 'movements') await deleteStockMovement(id);
      }
      
      toast.success(t("inventory.bulkDeletedSuccess") || "Items deleted successfully");
      if (type === 'ingredients') setSelectedIngredients(new Set());
      else if (type === 'recipes') setSelectedRecipes(new Set());
      else setSelectedMovements(new Set());
      setExplicitDeleteIds(null);
      loadData();
    } catch (error) {
      console.error("Error bulk deleting:", error);
      toast.error(t("inventory.bulkDeleteError") || "Failed to delete items");
    }
  }

  async function handleAdjustStock(ingredientId: string, quantity: number) {
    try {
      await adjustStock(ingredientId, quantity, "Manual adjustment");
      toast.success(t("inventory.stockAdjusted") || "Stock adjusted successfully");
      setAdjustingStock(null);
      setAdjustmentQuantity("");
      loadData();
    } catch (error) {
      console.error("Error adjusting stock:", error);
      toast.error(t("inventory.stockAdjustError") || "Failed to adjust stock");
    }
  }

  function openDeleteDialog(type: string, target?: string, explicitIds?: string[]) {
    setDeleteType(type);
    setDeleteTarget(target || null);
    if (explicitIds) {
      setExplicitDeleteIds(explicitIds);
    }
    setDeleteDialogOpen(true);
  }

  async function confirmDelete() {
    if (deleteType === 'ingredient' && deleteTarget) {
      await handleDeleteIngredient(deleteTarget);
    } else if (deleteType === 'recipe' && deleteTarget) {
      await handleDeleteRecipe(deleteTarget);
    } else if (deleteType === 'movement' && deleteTarget) {
      await handleDeleteStockMovement(deleteTarget);
    } else if (deleteType === 'bulk-ingredients') {
      await handleBulkDelete('ingredients', explicitDeleteIds || undefined);
    } else if (deleteType === 'bulk-recipes') {
      await handleBulkDelete('recipes', explicitDeleteIds || undefined);
    } else if (deleteType === 'bulk-movements') {
      await handleBulkDelete('movements', explicitDeleteIds || undefined);
    }
    setDeleteDialogOpen(false);
    setDeleteTarget(null);
    setDeleteType(null);
    setExplicitDeleteIds(null);
  }

  const filteredIngredients = ingredients.filter((ing) =>
    ing.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    ing.barcode?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto mb-4"></div>
          <p className="text-slate-400">{t("inventory.loading") || "Loading..."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <Package className="h-4 w-4" />
              {t("inventory.totalIngredients") || "Total Ingredients"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-white">{stats?.total_ingredients || 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-yellow-500" />
              {t("inventory.lowStock") || "Low Stock"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-500">{stats?.low_stock_count || 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <Square className="h-4 w-4 text-red-500" />
              {t("inventory.outOfStock") || "Out of Stock"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-500">{stats?.out_of_stock_count || 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <ChefHat className="h-4 w-4" />
              {t("inventory.totalRecipes") || "Total Recipes"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-white">{stats?.total_recipes || 0}</div>
          </CardContent>
        </Card>
      </div>

      {/* Active Alerts */}
      {alerts.length > 0 && (
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-white">
              <Bell className="h-5 w-5 text-red-500" />
              {t("inventory.activeAlerts") || "Active Stock Alerts"}
              <Badge variant="destructive">{alerts.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {(alerts || []).slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center justify-between p-3 bg-slate-800 rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <AlertTriangle className={`h-4 w-4 ${
                      alert.alert_type === 'out_of_stock' ? 'text-red-500' : 'text-yellow-500'
                    }`} />
                    <div>
                      <p className="text-sm font-medium text-white">{(alert as any).ingredient_name || 'Unknown'}</p>
                      <p className="text-xs text-slate-400">
                        {alert.alert_type === 'out_of_stock'
                          ? t("inventory.outOfStock") || "Out of stock"
                          : t("inventory.lowStock") || "Low stock"}
                        : {alert.current_stock.toFixed(2)} / {alert.threshold.toFixed(2)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content Tabs */}
      <Tabs defaultValue="ingredients" className="space-y-4">
        <TabsList className="bg-slate-900 border-slate-800">
          <TabsTrigger value="ingredients" className="data-[state=active]:bg-purple-600">
            <Package className="h-4 w-4 mr-2" />
            {t("inventory.ingredients") || "Ingredients"}
          </TabsTrigger>
          <TabsTrigger value="recipes" className="data-[state=active]:bg-purple-600">
            <ChefHat className="h-4 w-4 mr-2" />
            {t("inventory.recipes") || "Recipes"}
          </TabsTrigger>
          <TabsTrigger value="movements" className="data-[state=active]:bg-purple-600">
            <History className="h-4 w-4 mr-2" />
            {t("inventory.movements") || "Stock Movements"}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ingredients" className="space-y-4">
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <CardTitle className="text-white">{t("inventory.ingredients") || "Ingredients"}</CardTitle>
                  {selectedIngredients.size > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-slate-400">{selectedIngredients.size} selected</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => openDeleteDialog('bulk-ingredients')}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Delete Selected
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedIngredients(new Set())}
                      >
                        <X className="h-4 w-4 mr-1" />
                        Clear
                      </Button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder={t("inventory.searchIngredients") || "Search ingredients..."}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10 bg-slate-800 border-slate-700 text-white w-64"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Dialog open={isAddIngredientOpen} onOpenChange={setIsAddIngredientOpen}>
                      <DialogTrigger asChild>
                        <Button 
                          className="bg-gradient-to-r from-purple-600 to-pink-600"
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("inventory.addIngredient") || "Add Ingredient"}
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-lg">
                        <DialogHeader>
                          <DialogTitle>{t("inventory.addIngredient") || "Add Ingredient"}</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                          <div>
                            <Label>{t("inventory.name") || "Name"}</Label>
                            <Input
                              value={newIngredient.name}
                              onChange={(e) => setNewIngredient({...newIngredient, name: e.target.value})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <div>
                            <Label>{t("inventory.barcode") || "Barcode"}</Label>
                            <Input
                              value={newIngredient.barcode}
                              onChange={(e) => setNewIngredient({...newIngredient, barcode: e.target.value})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <div>
                            <Label>{t("inventory.unit") || "Unit"}</Label>
                            <select
                              value={newIngredient.unit_id}
                              onChange={(e) => setNewIngredient({...newIngredient, unit_id: e.target.value})}
                              className="w-full bg-slate-800 border-slate-700 text-white p-2 rounded"
                            >
                              <option value="">{t("inventory.selectUnit") || "Select unit"}</option>
                              {units.map((unit) => (
                                <option key={unit.id} value={unit.id}>
                                  {unit.code}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <Label>{t("inventory.currentStock") || "Current Stock"}</Label>
                            <Input
                              type="number"
                              value={newIngredient.current_stock}
                              onChange={(e) => setNewIngredient({...newIngredient, current_stock: Number(e.target.value)})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <div>
                            <Label>{t("inventory.minStockThreshold") || "Min Stock Threshold"}</Label>
                            <Input
                              type="number"
                              value={newIngredient.min_stock_threshold}
                              onChange={(e) => setNewIngredient({...newIngredient, min_stock_threshold: Number(e.target.value)})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <div>
                            <Label>{t("inventory.costPerUnit") || "Cost Per Unit"}</Label>
                            <Input
                              type="number"
                              value={newIngredient.cost_per_unit}
                              onChange={(e) => setNewIngredient({...newIngredient, cost_per_unit: Number(e.target.value)})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <div>
                            <Label>{t("inventory.category") || "Category"}</Label>
                            <Input
                              value={newIngredient.category}
                              onChange={(e) => setNewIngredient({...newIngredient, category: e.target.value})}
                              className="bg-slate-800 border-slate-700 text-white"
                            />
                          </div>
                          <Button onClick={handleAddIngredient} className="w-full">
                            {t("inventory.add") || "Add"}
                          </Button>
                        </div>
                      </DialogContent>
                    </Dialog>
                    {ingredients.length > 0 && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          if (window.confirm(`هل أنت متأكد من حذف جميع المكونات (${ingredients.length})؟`)) {
                            const allIngredientIds = ingredients.map(i => i.id);
                            openDeleteDialog('bulk-ingredients', undefined, allIngredientIds);
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        حذف الكل
                      </Button>
                    )}
                  </div>
                    <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-lg">
                      <DialogHeader>
                        <DialogTitle>{t("inventory.addIngredient") || "Add Ingredient"}</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div>
                          <Label>{t("inventory.name") || "Name"}</Label>
                          <Input
                            value={newIngredient.name}
                            onChange={(e) => setNewIngredient({...newIngredient, name: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.barcode") || "Barcode"}</Label>
                          <Input
                            value={newIngredient.barcode}
                            onChange={(e) => setNewIngredient({...newIngredient, barcode: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.unit") || "Unit"}</Label>
                          <select
                            value={newIngredient.unit_id}
                            onChange={(e) => setNewIngredient({...newIngredient, unit_id: e.target.value})}
                            className="w-full bg-slate-800 border-slate-700 text-white p-2 rounded"
                          >
                            <option value="">{t("inventory.selectUnit") || "Select unit"}</option>
                            {units.map((unit) => (
                              <option key={unit.id} value={unit.id}>
                                {unit.name_en} ({unit.code})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <Label>{t("inventory.initialStock") || "Initial Stock"}</Label>
                          <Input
                            type="number"
                            value={newIngredient.current_stock}
                            onChange={(e) => setNewIngredient({...newIngredient, current_stock: parseFloat(e.target.value) || 0})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.minThreshold") || "Min Threshold"}</Label>
                          <Input
                            type="number"
                            value={newIngredient.min_stock_threshold}
                            onChange={(e) => setNewIngredient({...newIngredient, min_stock_threshold: parseFloat(e.target.value) || 0})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.cost") || "Cost per Unit"}</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={newIngredient.cost_per_unit}
                            onChange={(e) => setNewIngredient({...newIngredient, cost_per_unit: parseFloat(e.target.value) || 0})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.category") || "Category"}</Label>
                          <Input
                            value={newIngredient.category}
                            onChange={(e) => setNewIngredient({...newIngredient, category: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div className="flex justify-end gap-2 pt-4">
                          <Button
                            variant="outline"
                            onClick={() => setIsAddIngredientOpen(false)}
                            className="bg-slate-800 border-slate-700 text-white"
                          >
                            {t("inventory.cancel") || "Cancel"}
                          </Button>
                          <Button onClick={handleAddIngredient}>
                            {t("inventory.save") || "Save"}
                          </Button>
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                  <Dialog open={isEditIngredientOpen} onOpenChange={setIsEditIngredientOpen}>
                    <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-lg">
                      <DialogHeader>
                        <DialogTitle>{t("inventory.editIngredient") || "Edit Ingredient"}</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div>
                          <Label>{t("inventory.name") || "Name"}</Label>
                          <Input
                            value={newIngredient.name}
                            onChange={(e) => setNewIngredient({...newIngredient, name: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.barcode") || "Barcode"}</Label>
                          <Input
                            value={newIngredient.barcode}
                            onChange={(e) => setNewIngredient({...newIngredient, barcode: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.unit") || "Unit"}</Label>
                          <select
                            value={newIngredient.unit_id}
                            onChange={(e) => setNewIngredient({...newIngredient, unit_id: e.target.value})}
                            className="w-full bg-slate-800 border-slate-700 text-white rounded-md p-2"
                          >
                            <option value="">{t("inventory.selectUnit") || "Select unit"}</option>
                            {units.map((unit) => (
                              <option key={unit.id} value={unit.id}>
                                {unit.name_ar || unit.name_en || unit.code}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <Label>{t("inventory.minThreshold") || "Min Threshold"}</Label>
                          <Input
                            type="number"
                            value={newIngredient.min_stock_threshold}
                            onChange={(e) => setNewIngredient({...newIngredient, min_stock_threshold: parseFloat(e.target.value) || 0})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.cost") || "Cost per Unit"}</Label>
                          <Input
                            type="number"
                            value={newIngredient.cost_per_unit}
                            onChange={(e) => setNewIngredient({...newIngredient, cost_per_unit: parseFloat(e.target.value) || 0})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <Label>{t("inventory.category") || "Category"}</Label>
                          <Input
                            value={newIngredient.category}
                            onChange={(e) => setNewIngredient({...newIngredient, category: e.target.value})}
                            className="bg-slate-800 border-slate-700 text-white"
                          />
                        </div>
                        <div className="flex justify-end gap-2 pt-4">
                          <Button
                            variant="outline"
                            onClick={() => setIsEditIngredientOpen(false)}
                            className="bg-slate-800 border-slate-700 text-white"
                          >
                            {t("inventory.cancel") || "Cancel"}
                          </Button>
                          <Button onClick={handleUpdateIngredient}>
                            {t("inventory.save") || "Save"}
                          </Button>
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {filteredIngredients.map((ingredient) => (
                  <div
                    key={ingredient.id}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors border-l-4"
                    style={{
                      borderLeftColor: ingredient.stock_status === 'out_of_stock' ? '#ef4444' :
                                    ingredient.stock_status === 'low_stock' ? '#eab308' : '#22c55e'
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={selectedIngredients.has(ingredient.id)}
                        onChange={(e) => {
                          const newSet = new Set(selectedIngredients);
                          if (e.target.checked) {
                            newSet.add(ingredient.id);
                          } else {
                            newSet.delete(ingredient.id);
                          }
                          setSelectedIngredients(newSet);
                        }}
                        className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-purple-600 focus:ring-purple-500"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-3">
                          <h3 className="font-bold text-white text-lg">{ingredient.name}</h3>
                          {ingredient.barcode && (
                            <Badge variant="outline" className="text-xs text-slate-300">
                              {ingredient.barcode}
                            </Badge>
                          )}
                          {ingredient.category && (
                            <Badge className="text-xs bg-gradient-to-r from-blue-500 to-purple-500">
                              {ingredient.category}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-4 mt-3 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400">{t("inventory.unit") || "Unit"}:</span>
                            <span className="font-semibold text-orange-400">
                              {ingredient.unit?.code || ingredient.unit?.name_en || ingredient.unit?.name_ar || '-'}
                            </span>
                          </div>
                          <span className="text-slate-600">|</span>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400">{t("inventory.cost") || "Cost"}:</span>
                            <span className="font-semibold text-emerald-400">
                              {ingredient.cost_per_unit.toFixed(2)} DH
                            </span>
                          </div>
                          <span className="text-slate-600">|</span>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400">{t("inventory.minStock") || "Min"}:</span>
                            <span className="font-semibold text-amber-400">
                              {ingredient.min_stock_threshold}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      {adjustingStock === ingredient.id ? (
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            placeholder="Qty"
                            value={adjustmentQuantity}
                            onChange={(e) => setAdjustmentQuantity(e.target.value)}
                            className="w-24 bg-slate-700 border-slate-600 text-white"
                          />
                          <Button
                            size="sm"
                            onClick={() => handleAdjustStock(ingredient.id, parseFloat(adjustmentQuantity) || 0)}
                          >
                            {t("inventory.save") || "Save"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAdjustingStock(null);
                              setAdjustmentQuantity("");
                            }}
                          >
                            {t("inventory.cancel") || "Cancel"}
                          </Button>
                        </div>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditIngredient(ingredient)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <div className="text-right">
                            <div className="flex items-center gap-2">
                              <p className="text-2xl font-bold text-white">
                                {ingredient.current_stock.toFixed(2)}
                              </p>
                              <span className="text-sm text-slate-400">
                                {ingredient.unit?.code || ''}
                              </span>
                            </div>
                            <p className="text-xs mt-1">
                              {ingredient.stock_status === 'out_of_stock' && (
                                <span className="text-red-500 font-semibold">{t("inventory.outOfStock") || "Out of stock"}</span>
                              )}
                              {ingredient.stock_status === 'low_stock' && (
                                <span className="text-yellow-500 font-semibold">{t("inventory.lowStock") || "Low stock"}</span>
                              )}
                              {ingredient.stock_status === 'in_stock' && (
                                <span className="text-green-500 font-semibold">{t("inventory.inStock") || "In stock"}</span>
                              )}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAdjustingStock(ingredient.id);
                              setAdjustmentQuantity("");
                            }}
                          >
                            <TrendingUp className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-500 hover:text-red-600 hover:bg-red-950/50"
                            onClick={() => openDeleteDialog('ingredient', ingredient.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {filteredIngredients.length === 0 && (
                  <div className="text-center py-8 text-slate-400">
                    {t("inventory.noIngredients") || "No ingredients found"}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="recipes" className="space-y-4">
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <CardTitle className="text-white">{t("inventory.recipes") || "Recipes"}</CardTitle>
                  {selectedRecipes.size > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-slate-400">{selectedRecipes.size} selected</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => openDeleteDialog('bulk-recipes')}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Delete Selected
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedRecipes(new Set())}
                      >
                        <X className="h-4 w-4 mr-1" />
                        Clear
                      </Button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    className="bg-gradient-to-r from-purple-600 to-pink-600"
                    onClick={() => setRecipeDialogOpen(true)}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("inventory.addRecipe") || "Add Recipe"}
                  </Button>
                  {recipes.length > 0 && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        if (window.confirm(`هل أنت متأكد من حذف جميع الوصفات (${recipes.length})؟`)) {
                          const allRecipeIds = recipes.map(r => r.id);
                          openDeleteDialog('bulk-recipes', undefined, allRecipeIds);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      حذف الكل
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {recipes.map((recipe) => (
                  <div
                    key={recipe.id}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={selectedRecipes.has(recipe.id)}
                        onChange={(e) => {
                          const newSet = new Set(selectedRecipes);
                          if (e.target.checked) {
                            newSet.add(recipe.id);
                          } else {
                            newSet.delete(recipe.id);
                          }
                          setSelectedRecipes(newSet);
                        }}
                        className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-purple-600 focus:ring-purple-500"
                      />
                      <div className="flex-1">
                        <h3 className="font-medium text-white">{recipe.product_name}</h3>
                        <div className="flex items-center gap-4 mt-2 text-sm text-slate-400">
                          <span>{t("inventory.serves") || "Serves"}: {recipe.serving_size || 1}</span>
                          <span>{t("inventory.cost") || "Cost"}: {recipe.total_cost?.toFixed(2) || '0.00'} DH</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-500 hover:text-red-600 hover:bg-red-950/50"
                        onClick={() => openDeleteDialog('recipe', recipe.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
                {recipes.length === 0 && (
                  <div className="text-center py-8 text-slate-400">
                    {t("inventory.noRecipes") || "No recipes found"}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="movements" className="space-y-4">
          <Card className="bg-slate-900 border-slate-800">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <CardTitle className="text-white">{t("inventory.movements") || "Stock Movements"}</CardTitle>
                  {selectedMovements.size > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-slate-400">{selectedMovements.size} selected</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => openDeleteDialog('bulk-movements')}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Delete Selected
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedMovements(new Set())}
                      >
                        <X className="h-4 w-4 mr-1" />
                        Clear
                      </Button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {stockMovements.length > 0 && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        if (window.confirm(`هل أنت متأكد من حذف جميع حركات المخزون (${stockMovements.length})؟`)) {
                          const allMovementIds = stockMovements.map(m => m.id);
                          openDeleteDialog('bulk-movements', undefined, allMovementIds);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      حذف الكل
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {stockMovements.length === 0 ? (
                  <div className="text-center py-8 text-slate-400">
                    <History className="h-12 w-12 mx-auto mb-2 opacity-50" />
                    <p>{t("inventory.noMovements") || "No stock movements found"}</p>
                  </div>
                ) : (
                  stockMovements.map((movement) => (
                    <div
                      key={movement.id}
                      className="flex items-center justify-between p-4 bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={selectedMovements.has(movement.id)}
                          onChange={(e) => {
                            const newSet = new Set(selectedMovements);
                            if (e.target.checked) {
                              newSet.add(movement.id);
                            } else {
                              newSet.delete(movement.id);
                            }
                            setSelectedMovements(newSet);
                          }}
                          className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-purple-600 focus:ring-purple-500"
                        />
                        <div className="flex-1">
                          <h3 className="font-medium text-white">{(movement as any).ingredient_name || 'Unknown'}</h3>
                          <div className="flex items-center gap-4 mt-2 text-sm">
                            <span className={`font-bold ${
                              movement.quantity > 0 ? 'text-green-400' : 
                              movement.quantity < 0 ? 'text-red-400' : 'text-slate-400'
                            }`}>
                              {movement.quantity > 0 ? '+' : movement.quantity < 0 ? '-' : ''}{Math.abs(movement.quantity).toFixed(2)}
                            </span>
                            <span className="text-slate-400">{(movement as any).unit_code || ''}</span>
                            <span className={`px-2 py-1 rounded text-xs ${
                              movement.movement_type === 'addition' ? 'bg-green-500/20 text-green-400' :
                              movement.movement_type === 'deduction' ? 'bg-red-500/20 text-red-400' :
                              movement.movement_type === 'return' ? 'bg-blue-500/20 text-blue-400' :
                              'bg-slate-500/20 text-slate-400'
                            }`}>
                              {movement.movement_type}
                            </span>
                            <span className="text-slate-500">
                              {(movement as any).previous_stock?.toFixed(2) || 0} → {(movement as any).new_stock?.toFixed(2) || 0}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {new Date(movement.created_at).toLocaleString()}
                            {movement.reason && <span className="mr-2">• {movement.reason}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-500 hover:text-red-600 hover:bg-red-950/50"
                          onClick={() => openDeleteDialog('movement', movement.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-red-500 flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              {deleteType?.includes('bulk') ? 'Delete Multiple Items' : 'Delete Item'}
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-slate-300">
              {deleteType?.includes('bulk') 
                ? `Are you sure you want to delete ${deleteType === 'bulk-ingredients' ? selectedIngredients.size : deleteType === 'bulk-recipes' ? selectedRecipes.size : selectedMovements.size} selected items? This action cannot be undone.`
                : 'Are you sure you want to delete this item? This action cannot be undone.'
              }
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              className="bg-slate-800 border-slate-700 text-white"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export { InventoryTab };
export default InventoryTab;
