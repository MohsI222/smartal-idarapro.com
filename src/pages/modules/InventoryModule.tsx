// Advanced Inventory Dashboard Module
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  Bell,
  Upload,
  FileText,
  Check,
  X,
  Loader2
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { useAuth } from "@/context/AuthContext";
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
import { extractInventoryItemsFromFile, type InventoryImportItem } from "@/lib/inventoryDocumentImport";
import { parseInventoryItemsToStockUpdates, parseInvoiceTextToStockUpdates, type ParsedStockUpdate } from "@/lib/inventory/importAnalyzer";

export function InventoryModule() {
  const { t } = useI18n();
  const { token } = useAuth();
  const [stats, setStats] = useState<InventoryDashboardStats | null>(null);
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [recipes, setRecipes] = useState<InventoryRecipe[]>([]);
  const [alerts, setAlerts] = useState<InventoryStockAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");

  // Import document state
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [parsedUpdates, setParsedUpdates] = useState<ParsedStockUpdate[]>([]);
  const [applyingUpdates, setApplyingUpdates] = useState(false);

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

  // Import document functions
  async function handleImportFile(file: File) {
    try {
      setImporting(true);
      setImportFile(file);

      // Extract items from file (structured data)
      const items = await extractInventoryItemsFromFile(file, token);

      // Parse and match with existing products using structured data
      const updates = parseInventoryItemsToStockUpdates(items, ingredients);

      setParsedUpdates(updates);
    } catch (error) {
      console.error("Error importing file:", error);
      alert("Failed to import file. Please try again.");
    } finally {
      setImporting(false);
    }
  }

  async function applyStockUpdates() {
    if (!token || parsedUpdates.length === 0) return;

    try {
      setApplyingUpdates(true);

      // Generate unique operation ID to prevent double updates
      const operationId = `import-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // Send updates to server
      const response = await fetch("/api/inventory/batch-update-stock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operation_id: operationId,
          updates: parsedUpdates.map(u => ({
            ingredient_id: u.matchedProduct!.id,
            new_stock: u.newStock,
            delta: u.extractedQuantity,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to update stock");
      }

      // Reload data
      await loadData();

      // Close dialog and reset
      setImportDialogOpen(false);
      setImportFile(null);
      setParsedUpdates([]);
    } catch (error) {
      console.error("Error applying updates:", error);
      alert("Failed to apply stock updates. Please try again.");
    } finally {
      setApplyingUpdates(false);
    }
  }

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
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setImportDialogOpen(true)}
            className="border-purple-600/50 hover:bg-purple-600/10"
          >
            <Upload className="h-4 w-4 mr-2" />
            Import from Invoice
          </Button>
          <Button className="bg-gradient-to-r from-purple-600 to-pink-600">
            <Plus className="h-4 w-4 mr-2" />
            {t("inventory.addIngredient") || "Add Ingredient"}
          </Button>
        </div>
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

      {/* Import Document Dialog */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Import Stock from Invoice/Document
            </DialogTitle>
          </DialogHeader>

          {!importFile ? (
            // File upload state
            <div className="space-y-4">
              <div className="border-2 border-dashed border-slate-700 rounded-lg p-8 text-center hover:border-purple-600 transition-colors">
                <Upload className="h-12 w-12 mx-auto mb-4 text-slate-400" />
                <p className="text-slate-300 mb-2">
                  Upload your invoice or document (PDF, Excel, or Image)
                </p>
                <p className="text-sm text-slate-500 mb-4">
                  Supported formats: PDF, XLSX, XLS, JPG, PNG
                </p>
                <input
                  type="file"
                  accept=".pdf,.xlsx,.xls,.jpg,.jpeg,.png,image/*"
                  capture="environment"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImportFile(file);
                  }}
                  className="hidden"
                  id="import-file-input"
                />
                <label htmlFor="import-file-input">
                  <Button className="bg-purple-600 hover:bg-purple-700 w-full sm:w-auto">
                    <Upload className="h-4 w-4 mr-2" />
                    Select File
                  </Button>
                </label>
              </div>
            </div>
          ) : importing ? (
            // Processing state
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 className="h-12 w-12 animate-spin text-purple-600 mb-4" />
              <p className="text-slate-300">Extracting and analyzing document...</p>
            </div>
          ) : parsedUpdates.length === 0 ? (
            // No matches found
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-4 bg-yellow-900/20 border border-yellow-700 rounded-lg">
                <AlertTriangle className="h-5 w-5 text-yellow-500" />
                <div>
                  <p className="text-yellow-300 font-medium">No matching products found</p>
                  <p className="text-sm text-yellow-400">
                    The document was processed but no products could be matched with your inventory.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => {
                  setImportFile(null);
                  setParsedUpdates([]);
                }}>
                  Try Another File
                </Button>
                <Button onClick={() => setImportDialogOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          ) : (
            // Preview state
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-slate-300">
                  Found {parsedUpdates.length} product(s) to update
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setImportFile(null);
                    setParsedUpdates([]);
                  }}
                >
                  Try Another File
                </Button>
              </div>

              <div className="space-y-2 max-h-[400px] overflow-y-auto">
                {parsedUpdates.map((update, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between p-4 bg-slate-800 rounded-lg"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-sm text-slate-400">Invoice:</span>
                        <span className="text-white font-medium">{update.invoiceItemName}</span>
                        <Badge variant="outline" className="text-xs">
                          {Math.round(update.matchConfidence * 100)}% match
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <Check className="h-4 w-4 text-green-500" />
                        <span className="text-white">{update.matchedProduct?.name}</span>
                        {update.potentialMatches && update.potentialMatches.length > 1 && (
                          <span className="text-xs text-yellow-400 ml-2">
                            ({update.potentialMatches.length} similar products)
                          </span>
                        )}
                      </div>
                      {update.potentialMatches && update.potentialMatches.length > 1 && (
                        <div className="text-xs text-slate-500 mb-2">
                          Other matches: {update.potentialMatches.slice(1, 3).map(m => m.product.name).join(', ')}
                          {update.potentialMatches.length > 3 && '...'}
                        </div>
                      )}
                      <div className="flex items-center gap-4 text-sm">
                        <span className="text-slate-400">
                          Current: <span className="text-white font-medium">{update.currentStock.toFixed(2)}</span>
                        </span>
                        <span className="text-purple-400">→</span>
                        <span className="text-green-400">
                          New: <span className="text-white font-medium">{update.newStock.toFixed(2)}</span>
                        </span>
                        <span className="text-slate-400">
                          (+{update.extractedQuantity.toFixed(2)} extracted)
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-700">
                <Button
                  variant="outline"
                  onClick={() => setImportDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  onClick={applyStockUpdates}
                  disabled={applyingUpdates}
                  className="bg-gradient-to-r from-purple-600 to-pink-600"
                >
                  {applyingUpdates ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Applying...
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 mr-2" />
                      Apply Updates
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
