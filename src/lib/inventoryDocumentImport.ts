import Tesseract from "tesseract.js";
import * as XLSX from "xlsx";
import type { VisionReceiptItem } from "@/lib/inventoryVisionTypes";

export interface InventoryImportItem {
  name: string;
  quantity: number;
  unit?: string;
}

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** استخراج بنود المخزون من صورة / Excel / PDF / Word */
export async function extractInventoryItemsFromFile(file: File, token: string | null): Promise<InventoryImportItem[]> {
  const ext = extOf(file.name);
  const mime = file.type || "";

  if (mime.startsWith("image/")) {
    // For images, use OCR and parse the text
    const r = await Tesseract.recognize(file, "ara+eng+fra", {});
    const text = (r.data.text || "").trim();
    return parseOcrTextToItems(text);
  }

  if (ext === "xlsx" || ext === "xls" || mime.includes("spreadsheet")) {
    return parseExcelFile(file);
  }

  if (ext === "pdf" || mime === "application/pdf") {
    if (!token) throw new Error("auth");
    const fd = new FormData();
    fd.append("file", file, file.name);
    const res = await fetch("/api/inventory/extract-document-text", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error || "PDF extract failed");
    }
    const j = (await res.json()) as { text?: string };
    const text = (j.text || "").trim();
    return parseOcrTextToItems(text);
  }

  if (ext === "docx" || ext === "doc" || mime.includes("wordprocessingml") || mime.includes("msword")) {
    if (!token) throw new Error("auth");
    const fd = new FormData();
    fd.append("file", file, file.name);
    const res = await fetch("/api/inventory/extract-document-text", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error || "Word extract failed");
    }
    const j = (await res.json()) as { text?: string };
    const text = (j.text || "").trim();
    return parseOcrTextToItems(text);
  }

  throw new Error("unsupported file type");
}

/** تحليل ملف Excel واستخراج المنتجات والكميات بدقة */
async function parseExcelFile(file: File): Promise<InventoryImportItem[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const name = wb.SheetNames[0];
  const sheet = name ? wb.Sheets[name] : null;
  if (!sheet) return [];

  // Read as JSON with header detection
  const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];

  if (jsonData.length < 2) return [];

  // Get headers from first row
  const headers = jsonData[0].map((h: any) => String(h || "").trim().toLowerCase());

  // Find column indices - flexible matching
  const nameColIndex = headers.findIndex(h =>
    h.includes('صنف') || h.includes('اسم') || h.includes('designation') || h.includes('produit') ||
    h.includes('product') || h.includes('item') || h.includes('name') || h.includes('article')
  );
  const quantityColIndex = headers.findIndex(h =>
    h.includes('حبة') || h.includes('pcs') || h.includes('quantity') || h.includes('quantité') ||
    h.includes('كمية') || h.includes('قيمة') || h.includes('قيمة (وحدة)') || h.includes('valeur') ||
    h.includes('qty') || h.includes('qte') || h.includes('montant')
  );
  const unitColIndex = headers.findIndex(h =>
    h.includes('وحدة') || h.includes('unit') || h.includes('unité') || h.includes('نوع') ||
    h.includes('kind') || h.includes('type')
  );

  const items: InventoryImportItem[] = [];

  // Keywords to skip (totals, subtotals, etc.)
  const skipKeywords = [
    'إجمالي', 'مجموع', 'المجموع', 'الإجمالي الكلي', 'subtotal', 'total', 'somme', 'total général',
    'tax', 'tva', 'shipping', 'livraison', 'tva', 'إضرائب', 'ضريبة', 'شحن', 'توصيل'
  ];

  // Start from row 1 (skip header)
  for (let i = 1; i < jsonData.length; i++) {
    const row = jsonData[i];
    if (!row || row.length === 0) continue;

    // Extract name
    const name = nameColIndex >= 0 ? String(row[nameColIndex] || "").trim() : "";
    if (!name) continue;

    // Skip if name contains total/subtotal keywords
    const nameLower = name.toLowerCase();
    if (skipKeywords.some(keyword => nameLower.includes(keyword))) continue;

    // Extract quantity - use the exact value from Excel
    let quantity = 0;
    if (quantityColIndex >= 0) {
      const qtyValue = row[quantityColIndex];
      if (typeof qtyValue === 'number') {
        quantity = qtyValue;
      } else if (typeof qtyValue === 'string') {
        quantity = parseFloat(qtyValue.replace(',', '.').replace(/\s/g, ''));
      }
    }

    // Skip if quantity is 0 or invalid
    if (!quantity || quantity <= 0 || isNaN(quantity)) continue;

    // Extract unit
    const unit = unitColIndex >= 0 ? String(row[unitColIndex] || "").trim() : undefined;

    items.push({ name, quantity, unit });
  }

  return items;
}

/** تحليل نص OCR واستخراج المنتجات والكميات */
function parseOcrTextToItems(text: string): InventoryImportItem[] {
  const items: InventoryImportItem[] = [];
  const lines = text.split(/[\n\r]+/).filter(line => line.trim().length > 0);

  // Keywords to skip (totals, subtotals, etc.)
  const skipKeywords = [
    'إجمالي', 'مجموع', 'المجموع', 'الإجمالي الكلي', 'subtotal', 'total', 'somme', 'total général',
    'tax', 'tva', 'shipping', 'livraison', 'tva', 'إضرائب', 'ضريبة', 'شحن', 'توصيل',
    'net à payer', 'net à payer', 'amount due', 'montant dû'
  ];

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip if line contains total/subtotal keywords
    const lineLower = trimmed.toLowerCase();
    if (skipKeywords.some(keyword => lineLower.includes(keyword))) continue;

    const parsed = parseLineForItem(line);
    if (parsed) {
      items.push(parsed);
    }
  }

  return items;
}

/** تحليل سطر واحد لاستخراج اسم المنتج والكمية */
function parseLineForItem(line: string): InventoryImportItem | null {
  const trimmed = line.trim();

  // Try to extract quantity (number) from the line
  const quantityMatch = trimmed.match(/(\d+(?:[.,]\d+)?)/);
  if (!quantityMatch) return null;

  const quantity = parseFloat(quantityMatch[1].replace(',', '.'));
  if (isNaN(quantity) || quantity <= 0) return null;

  // Product name is the text without the number
  let name = trimmed.replace(quantityMatch[0], '').trim();
  // Remove non-useful characters
  name = name.replace(/[^\p{L}\p{N}\s\-]/gu, ' ').replace(/\s+/g, ' ').trim();

  if (name.length < 2) return null;

  return { name, quantity };
}

/** استخراج نص موحّد من صورة / Excel / PDF / Word (مؤشر للتوافق) */
export async function extractPlainTextFromInventoryFile(file: File, token: string | null): Promise<string> {
  const items = await extractInventoryItemsFromFile(file, token);
  return items.map(item => `${item.name}\t${item.quantity}`).join('\n');
}

/** GPT-4o vision على الخادم — يعيد null إن لم يُضبط المفتاح أو فشل الطلب */
export async function fetchVisionReceiptItems(
  file: File,
  token: string | null
): Promise<VisionReceiptItem[] | null> {
  if (!token) return null;
  const mime = file.type || "";
  if (!mime.startsWith("image/")) return null;
  const fd = new FormData();
  fd.append("file", file, file.name || "scan.jpg");
  const res = await fetch("/api/inventory/vision-extract-receipt", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (res.status === 503) return null;
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || "Vision extract failed");
  }
  const j = (await res.json()) as { items?: VisionReceiptItem[] };
  const items = Array.isArray(j.items) ? j.items : [];
  return items.length ? items : null;
}
