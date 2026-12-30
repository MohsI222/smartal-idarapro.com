/** نموذج إضافة/تعديل منتج — Delivery Hub product CRUD modal with inventory integration. */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Save, Plus, Trash2, ChefHat, Package } from "lucide-react";
import { upsertProduct, FALLBACK_IMAGES } from "@/lib/deliveryHub/api";
import type { Product } from "@/lib/deliveryHub/types";
import { MediaUploadField } from "./MediaUploadField";
import { useI18n } from "@/i18n/I18nProvider";
import {
  fetchIngredients,
  fetchUnits,
  createRecipe,
  type InventoryIngredient,
  type InventoryUnit,
} from "@/lib/inventory/api";

export function ProductFormModal({
  open,
  onOpenChange,
  storeId,
  product,
  onSaved,
  token,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  product: Product | null;
  onSaved: (product: Product) => void;
  token: string | null;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [originalPrice, setOriginalPrice] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [sku, setSku] = useState("");
  const [stockQuantity, setStockQuantity] = useState("0");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [saving, setSaving] = useState(false);

  // Inventory integration
  const [productType, setProductType] = useState<"simple" | "composite" | "raw">("simple");
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [recipeItems, setRecipeItems] = useState<{
    ingredient_id: string;
    quantity: number;
    unit_id: string;
  }[]>([]);
  const [loadingInventory, setLoadingInventory] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(product?.title ?? "");
    setCategory(product?.category ?? "");
    setDescription(product?.description ?? "");
    setPrice(product ? String(product.price) : "");
    setOriginalPrice(product?.original_price != null ? String(product.original_price) : "");
    setImageUrl(product?.image_url ?? "");
    setVideoUrl(product?.video_url ?? "");
    setSku(product?.sku ?? "");
    setStockQuantity(product?.stock_quantity != null ? String(product.stock_quantity) : "0");
    setLowStockThreshold(product?.low_stock_threshold != null ? String(product.low_stockThreshold) : "5");

    // Load inventory data
    loadInventoryData();

    // Load existing recipe if editing composite product
    if (product?.id) {
      loadRecipeForProduct(product.id);
    }
  }, [open, product]);

  async function loadInventoryData() {
    if (!token) return;
    try {
      setLoadingInventory(true);
      const [ingredientsData, unitsData] = await Promise.all([
        fetchIngredients(),
        fetchUnits(),
      ]);
      setIngredients(Array.isArray(ingredientsData) ? ingredientsData : []);
      setUnits(Array.isArray(unitsData) ? unitsData : []);
    } catch (error) {
      console.error("Error loading inventory data:", error);
      setIngredients([]);
      setUnits([]);
    } finally {
      setLoadingInventory(false);
    }
  }

  async function loadRecipeForProduct(productId: string) {
    if (!token) return;
    try {
      const response = await fetch(`/api/inventory/recipes/by-product/${productId}`, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      // Handle 404 silently (no recipe exists)
      if (response.status === 404) {
        setProductType("simple");
        return;
      }

      if (!response.ok) {
        throw new Error(`Recipe fetch failed: ${response.status}`);
      }

      const recipe = await response.json();
      if (recipe && recipe.items) {
        setRecipeItems(recipe.items.map((item: any) => ({
          ingredient_id: item.ingredient_id,
          quantity: item.quantity,
          unit_id: item.unit_id,
        })));
        setProductType("composite");
      }
    } catch (error) {
      // No recipe found or error, keep as simple product
      setProductType("simple");
    }
  }

  function addRecipeItem() {
    setRecipeItems([...recipeItems, { ingredient_id: "", quantity: 0, unit_id: "" }]);
  }

  function updateRecipeItem(index: number, field: keyof typeof recipeItems[0], value: string | number) {
    const updated = [...recipeItems];
    updated[index] = { ...updated[index], [field]: value };
    setRecipeItems(updated);
  }

  function removeRecipeItem(index: number) {
    setRecipeItems(recipeItems.filter((_, i) => i !== index));
  }

  async function handleSave() {
    if (!title.trim()) {
      toast.error(t("productForm.error.titleRequired"));
      return;
    }
    if (!token) {
      toast.error(t("productForm.error.loginRequired"));
      return;
    }
    const priceNum = Number(price);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      toast.error(t("productForm.error.invalidPrice"));
      return;
    }
    
    // Validate recipe items for composite products
    if (productType === "composite") {
      const validItems = recipeItems.filter(item => item.ingredient_id && item.quantity > 0);
      if (validItems.length === 0) {
        toast.error(t("productForm.error.recipeRequired"));
        return;
      }
    }
    
    setSaving(true);
    try {
      const saved = await upsertProduct(token, {
        id: product?.id,
        store_id: storeId,
        title: title.trim(),
        category: category.trim() || t("store.general"),
        description: description.trim() || null,
        price: priceNum,
        original_price: originalPrice.trim() ? Number(originalPrice) : null,
        image_url: imageUrl.trim() || null, // Empty string becomes null (MediaUploadField sends "", we convert to null)
        video_url: videoUrl.trim() || null, // Empty string becomes null
        in_stock: product?.in_stock ?? true,
        sku: sku.trim() || null,
        stock_quantity: parseInt(stockQuantity) || 0,
        low_stock_threshold: parseInt(lowStockThreshold) || 5,
      });
      
      // Save recipe if composite product
      if (productType === "composite" && saved.id) {
        const validItems = recipeItems.filter(item => item.ingredient_id && item.quantity > 0);
        if (validItems.length > 0) {
          await fetch("/api/inventory/recipes", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              product_id: saved.id,
              product_name: saved.title,
              description: saved.description,
              serves: 1,
              items: validItems,
            }),
          });
        }
      }
      
      onSaved(saved);
      toast.success(t("productForm.success.saved"));
      // Close modal immediately after successful save
      onOpenChange(false);
      
      // Reset form state
      setRecipeItems([]);
      setProductType("simple");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("productForm.error.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product ? t("productForm.edit") : t("productForm.add")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>{t("productForm.title")}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("productForm.titlePlaceholder")} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label>{t("productForm.sku")}</Label>
              <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="PRD-001" />
            </div>
            <div className="grid gap-2">
              <Label>{t("productForm.category")}</Label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={t("productForm.categoryPlaceholder")} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label>{t("productForm.price")}</Label>
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="45" />
            </div>
            <div className="grid gap-2">
              <Label>{t("productForm.originalPrice")}</Label>
              <Input
                type="number"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                placeholder="60"
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{t("productForm.description")}</Label>
            <textarea
              className="flex min-h-20 w-full rounded-xl border border-slate-700 bg-slate-900/50 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("productForm.descriptionPlaceholder")}
            />
          </div>
          <MediaUploadField
            label={t("productForm.image")}
            kind="image"
            value={imageUrl}
            onChange={setImageUrl}
          />
          <MediaUploadField
            label={t("productForm.video")}
            kind="video"
            value={videoUrl}
            onChange={setVideoUrl}
            placeholder="https://youtube.com/..."
          />
          
          {/* Product Type - Inventory Integration */}
          <div className="grid gap-2">
            <Label>{t("productForm.productType") || "Product Type"}</Label>
            <Select value={productType} onValueChange={(value: any) => setProductType(value)}>
              <SelectTrigger className="bg-slate-900/50 border-slate-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-slate-900 border-slate-700">
                <SelectItem value="simple">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4" />
                    {t("productForm.type.simple") || "Simple Product (Ready-made)"}
                  </div>
                </SelectItem>
                <SelectItem value="composite">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-4 w-4" />
                    {t("productForm.type.composite") || "Composite Product (Uses ingredients)"}
                  </div>
                </SelectItem>
                <SelectItem value="raw">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4" />
                    {t("productForm.type.raw") || "Raw Material (Ingredient)"}
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Recipe Items - Only for composite products */}
          {productType === "composite" && (
            <div className="grid gap-4 p-4 bg-slate-900/50 rounded-xl border border-slate-700">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-2">
                  <ChefHat className="h-4 w-4" />
                  {t("productForm.recipeItems") || "Recipe Items (Ingredients)"}
                </Label>
                <Button size="sm" variant="outline" onClick={addRecipeItem}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              
              {recipeItems.map((item, index) => (
                <div key={index} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <Label className="text-xs">{t("productForm.ingredient") || "Ingredient"}</Label>
                    <Select
                      value={item.ingredient_id}
                      onValueChange={(value) => updateRecipeItem(index, "ingredient_id", value)}
                    >
                      <SelectTrigger className="bg-slate-800 border-slate-700 text-white">
                        <SelectValue placeholder={t("productForm.selectIngredient") || "Select ingredient"} />
                      </SelectTrigger>
                      <SelectContent className="bg-slate-800 border-slate-700 max-h-60 z-50 overflow-y-auto">
                        {ingredients.map((ing) => (
                          <SelectItem key={ing.id} value={ing.id}>
                            {ing.name} ({ing.unit?.name_en || ing.unit_id})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-3">
                    <Label className="text-xs">{t("productForm.quantity") || "Quantity"}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={item.quantity}
                      onChange={(e) => updateRecipeItem(index, "quantity", parseFloat(e.target.value) || 0)}
                      placeholder="0.25"
                      className="bg-slate-800 border-slate-700 text-white"
                    />
                  </div>
                  <div className="col-span-3">
                    <Label className="text-xs">{t("productForm.unit") || "Unit"}</Label>
                    <Select
                      value={item.unit_id}
                      onValueChange={(value) => updateRecipeItem(index, "unit_id", value)}
                    >
                      <SelectTrigger className="bg-slate-800 border-slate-700 text-white">
                        <SelectValue placeholder={t("productForm.selectUnit") || "Select unit"} />
                      </SelectTrigger>
                      <SelectContent className="bg-slate-800 border-slate-700 max-h-60 z-50">
                        {units.map((unit) => (
                          <SelectItem key={unit.id} value={unit.id}>
                            {unit.name_en} ({unit.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-1">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => removeRecipeItem(index)}
                      className="mt-4"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              
              {recipeItems.length === 0 && (
                <p className="text-sm text-slate-400 text-center py-4">
                  {t("productForm.noRecipeItems") || "No ingredients added yet"}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label>{t("productForm.stockQuantity")}</Label>
              <Input
                type="number"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                placeholder="0"
                min="0"
              />
            </div>
            <div className="grid gap-2">
              <Label>{t("productForm.lowStockThreshold")}</Label>
              <Input
                type="number"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                placeholder="5"
                min="0"
              />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("productForm.cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t("productForm.save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
