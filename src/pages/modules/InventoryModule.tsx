// Advanced Inventory Dashboard Module
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  Package, 
  AlertTriangle, 
  TrendingUp, 
  Plus, 
  Search, 
  Edit, 
  Trash2,
  ChefHat,
  History,
  Bell
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import {
  fetchIngredients,
  fetchRecipes,
  fetchDashboardStats,
  fetchStockAlerts,
  type InventoryIngredient,
  type InventoryRecipe,
  type InventoryDashboardStats,
  type InventoryStockAlert,
} from "@/lib/inventory/api";

export function InventoryModule() {
  const { t } = useI18n();
  const [stats, setStats] = useState<InventoryDashboardStats | null>(null);
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [recipes, setRecipes] = useState<InventoryRecipe[]>([]);
  const [alerts, setAlerts] = useState<InventoryStockAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      setLoading(true);
      const [statsData, ingredientsData, recipesData, alertsData] = await Promise.all([
        fetchDashboardStats(),
        fetchIngredients(),
        fetchRecipes(),
        fetchStockAlerts(false),
      ]);
      setStats(statsData);
      setIngredients(ingredientsData);
      setRecipes(recipesData);
      setAlerts(alertsData);
    } catch (error) {
      console.error("Error loading inventory data:", error);
    } finally {
      setLoading(false);
    }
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
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">{t("inventory.title") || "Advanced Inventory"}</h1>
          <p className="text-slate-400 mt-1">{t("inventory.subtitle") || "Manage ingredients, recipes, and stock"}</p>
        </div>
        <Button className="bg-gradient-to-r from-purple-600 to-pink-600">
          <Plus className="h-4 w-4 mr-2" />
          {t("inventory.addIngredient") || "Add Ingredient"}
        </Button>
      </div>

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
              <AlertTriangle className="h-4 w-4 text-red-500" />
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
              {alerts.slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center justify-between p-3 bg-slate-800 rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <AlertTriangle className={`h-4 w-4 ${
                      alert.alert_type === 'out_of_stock' ? 'text-red-500' : 'text-yellow-500'
                    }`} />
                    <div>
                      <p className="text-sm font-medium text-white">{alert.ingredient?.name}</p>
                      <p className="text-xs text-slate-400">
                        {alert.alert_type === 'out_of_stock' 
                          ? t("inventory.outOfStock") || "Out of stock"
                          : t("inventory.lowStock") || "Low stock"}
                        : {alert.current_stock.toFixed(2)} / {alert.threshold.toFixed(2)}
                      </p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline">
                    {t("inventory.resolve") || "Resolve"}
                  </Button>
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
                <CardTitle className="text-white">{t("inventory.ingredients") || "Ingredients"}</CardTitle>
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
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {filteredIngredients.map((ingredient) => (
                  <div
                    key={ingredient.id}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-3">
                        <h3 className="font-medium text-white">{ingredient.name}</h3>
                        {ingredient.barcode && (
                          <Badge variant="outline" className="text-xs">
                            {ingredient.barcode}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-4 mt-2 text-sm text-slate-400">
                        <span>{ingredient.unit?.name_en || ingredient.unit_id}</span>
                        <span>•</span>
                        <span>{t("inventory.cost") || "Cost"}: {ingredient.cost_per_unit.toFixed(2)}</span>
                        {ingredient.category && (
                          <>
                            <span>•</span>
                            <span>{ingredient.category}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-lg font-bold text-white">{ingredient.current_stock.toFixed(2)}</p>
                        <p className="text-xs text-slate-400">
                          {ingredient.stock_status === 'out_of_stock' && (
                            <span className="text-red-500">{t("inventory.outOfStock") || "Out of stock"}</span>
                          )}
                          {ingredient.stock_status === 'low_stock' && (
                            <span className="text-yellow-500">{t("inventory.lowStock") || "Low stock"}</span>
                          )}
                          {ingredient.stock_status === 'in_stock' && (
                            <span className="text-green-500">{t("inventory.inStock") || "In stock"}</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="outline">
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="outline">
                          <TrendingUp className="h-4 w-4" />
                        </Button>
                      </div>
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
                <CardTitle className="text-white">{t("inventory.recipes") || "Recipes"}</CardTitle>
                <Button className="bg-gradient-to-r from-purple-600 to-pink-600">
                  <Plus className="h-4 w-4 mr-2" />
                  {t("inventory.addRecipe") || "Add Recipe"}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {recipes.map((recipe) => (
                  <div
                    key={recipe.id}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
                  >
                    <div className="flex-1">
                      <h3 className="font-medium text-white">{recipe.product_name}</h3>
                      <div className="flex items-center gap-4 mt-2 text-sm text-slate-400">
                        <span>{t("inventory.serves") || "Serves"}: {recipe.serves}</span>
                        <span>•</span>
                        <span>{t("inventory.cost") || "Cost"}: {recipe.total_cost.toFixed(2)}</span>
                        {recipe.preparation_time && (
                          <>
                            <span>•</span>
                            <span>{t("inventory.prepTime") || "Prep Time"}: {recipe.preparation_time}m</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline">
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="outline">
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
              <CardTitle className="text-white">{t("inventory.movements") || "Stock Movements"}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {stats?.recent_movements.map((movement) => (
                  <div
                    key={movement.id}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg"
                  >
                    <div className="flex-1">
                      <h3 className="font-medium text-white">{movement.ingredient?.name}</h3>
                      <div className="flex items-center gap-4 mt-2 text-sm text-slate-400">
                        <span className={
                          movement.movement_type === 'deduction' ? 'text-red-500' : 'text-green-500'
                        }>
                          {movement.movement_type === 'deduction' ? '-' : '+'}
                          {Math.abs(movement.quantity).toFixed(2)} {movement.unit?.code}
                        </span>
                        <span>•</span>
                        <span>{movement.reference_type || 'Manual'}</span>
                        <span>•</span>
                        <span>{new Date(movement.created_at).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                ))}
                {(!stats?.recent_movements || stats.recent_movements.length === 0) && (
                  <div className="text-center py-8 text-slate-400">
                    {t("inventory.noMovements") || "No stock movements found"}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
