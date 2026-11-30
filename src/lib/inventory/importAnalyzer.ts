import type { InventoryIngredient } from "./inventory/types";
import type { InventoryImportItem } from "./inventoryDocumentImport";

export interface ParsedStockUpdate {
  /** اسم المنتج من الفاتورة */
  invoiceItemName: string;
  /** المنتج المطابق في المخزون */
  matchedProduct: InventoryIngredient | null;
  /** جميع المنتجات المطابقة المحتملة */
  potentialMatches: { product: InventoryIngredient; confidence: number }[];
  /** الكمية المستخرجة من الفاتورة */
  extractedQuantity: number;
  /** الرصيد الحالي */
  currentStock: number;
  /** الرصيد الجديد بعد التحديث */
  newStock: number;
  /** الثقة في المطابقة (0-1) */
  matchConfidence: number;
}

/**
 * تحليل النص المستخرج من الفاتورة واستخراج بنود المخزون
 */
export function parseInvoiceTextToStockUpdates(
  text: string,
  existingProducts: InventoryIngredient[]
): ParsedStockUpdate[] {
  const updates: ParsedStockUpdate[] = [];

  // تقسيم النص إلى أسطر
  const lines = text.split(/[\n\r]+/).filter(line => line.trim().length > 0);

  for (const line of lines) {
    // محاولة استخراج اسم المنتج والكمية من كل سطر
    const parsed = parseLineForItem(line);
    if (!parsed) continue;

    // البحث عن جميع المنتجات المطابقة المحتملة
    const allMatches = findAllMatchingProducts(parsed.itemName, existingProducts);

    if (allMatches.length > 0) {
      const bestMatch = allMatches[0];
      updates.push({
        invoiceItemName: parsed.itemName,
        matchedProduct: bestMatch.product,
        potentialMatches: allMatches,
        extractedQuantity: parsed.quantity,
        currentStock: bestMatch.product.current_stock,
        newStock: bestMatch.product.current_stock + parsed.quantity,
        matchConfidence: bestMatch.confidence,
      });
    }
  }

  // إزالة التكرارات (نفس المنتج المطابق)
  const uniqueUpdates = new Map<string, ParsedStockUpdate>();
  for (const update of updates) {
    if (update.matchedProduct) {
      const key = update.matchedProduct.id;
      if (!uniqueUpdates.has(key)) {
        uniqueUpdates.set(key, update);
      } else {
        // إذا كان المنتج موجود بالفعل، جمع الكميات
        const existing = uniqueUpdates.get(key)!;
        existing.extractedQuantity += update.extractedQuantity;
        existing.newStock = existing.currentStock + existing.extractedQuantity;
      }
    }
  }

  return Array.from(uniqueUpdates.values());
}

/**
 * تحليل بنود المخزون المنظمة مباشرة (من Excel)
 */
export function parseInventoryItemsToStockUpdates(
  items: InventoryImportItem[],
  existingProducts: InventoryIngredient[]
): ParsedStockUpdate[] {
  const updates: ParsedStockUpdate[] = [];

  for (const item of items) {
    // البحث عن جميع المنتجات المطابقة المحتملة
    const allMatches = findAllMatchingProducts(item.name, existingProducts);

    if (allMatches.length > 0) {
      // نأخذ أفضل مطابقة
      const bestMatch = allMatches[0];
      updates.push({
        invoiceItemName: item.name,
        matchedProduct: bestMatch.product,
        potentialMatches: allMatches,
        extractedQuantity: item.quantity,
        currentStock: bestMatch.product.current_stock,
        newStock: bestMatch.product.current_stock + item.quantity,
        matchConfidence: bestMatch.confidence,
      });
    }
  }

  // إزالة التكرارات (نفس المنتج المطابق)
  const uniqueUpdates = new Map<string, ParsedStockUpdate>();
  for (const update of updates) {
    if (update.matchedProduct) {
      const key = update.matchedProduct.id;
      if (!uniqueUpdates.has(key)) {
        uniqueUpdates.set(key, update);
      } else {
        // إذا كان المنتج موجود بالفعل، جمع الكميات
        const existing = uniqueUpdates.get(key)!;
        existing.extractedQuantity += update.extractedQuantity;
        existing.newStock = existing.current_stock + existing.extractedQuantity;
      }
    }
  }

  return Array.from(uniqueUpdates.values());
}

/**
 * تحليل سطر واحد لاستخراج اسم المنتج والكمية
 */
function parseLineForItem(line: string): { itemName: string; quantity: number } | null {
  const trimmed = line.trim();

  // محاولة استخراج رقم (الكمية) من السطر
  const quantityMatch = trimmed.match(/(\d+(?:[.,]\d+)?)/);
  if (!quantityMatch) return null;

  const quantity = parseFloat(quantityMatch[1].replace(',', '.'));
  if (isNaN(quantity) || quantity <= 0) return null;

  // اسم المنتج هو النص بدون الرقم
  let itemName = trimmed.replace(quantityMatch[0], '').trim();
  // إزالة الرموز غير المفيدة
  itemName = itemName.replace(/[^\p{L}\p{N}\s\-]/gu, ' ').replace(/\s+/g, ' ').trim();

  if (itemName.length < 2) return null;

  return { itemName, quantity };
}

/**
 * البحث عن جميع المنتجات المطابقة المحتملة
 */
function findAllMatchingProducts(
  itemName: string,
  products: InventoryIngredient[]
): { product: InventoryIngredient; confidence: number }[] {
  const itemNameLower = itemName.toLowerCase();
  const matches: { product: InventoryIngredient; confidence: number }[] = [];

  for (const product of products) {
    const productNameLower = product.name.toLowerCase();
    let confidence = 0;

    // مطابقة تامة
    if (productNameLower === itemNameLower) {
      confidence = 1.0;
    }
    // يحتوي على الاسم
    else if (productNameLower.includes(itemNameLower) || itemNameLower.includes(productNameLower)) {
      confidence = 0.8;
    }
    // مطابقة جزئية (كلمات مشتركة)
    else {
      const itemWords = itemNameLower.split(/\s+/);
      const productWords = productNameLower.split(/\s+/);
      const commonWords = itemWords.filter(w => productWords.includes(w));
      if (commonWords.length > 0) {
        confidence = commonWords.length / Math.max(itemWords.length, productWords.length);
      }
    }

    if (confidence > 0.3) {
      matches.push({ product, confidence });
    }
  }

  // ترتيب حسب الثقة (الأعلى أولاً)
  return matches.sort((a, b) => b.confidence - a.confidence);
}

/**
 * البحث عن منتج مطابق في المخزون (الأفضل فقط)
 */
function findMatchingProduct(
  itemName: string,
  products: InventoryIngredient[]
): { product: InventoryIngredient; confidence: number } | null {
  const matches = findAllMatchingProducts(itemName, products);
  return matches.length > 0 ? matches[0] : null;
}
