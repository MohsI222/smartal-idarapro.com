import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Download, X, FileText } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { CartEntry } from "./CartDrawer";
import type { Store } from "@/lib/deliveryHub/types";
import { FALLBACK_IMAGES } from "@/lib/deliveryHub/api";

// Add thermal print styles
const thermalPrintStyles = `
  @media print {
    /* Hide everything except invoice */
    body * {
      visibility: hidden !important;
    }
    
    #invoice-content, #invoice-content * {
      visibility: visible !important;
    }
    
    /* Position invoice at top-left */
    #invoice-content {
      position: absolute;
      left: 0;
      top: 0;
      width: 80mm;
      padding: 2mm;
      margin: 0 !important;
      background: white !important;
      box-shadow: none !important;
      border: none !important;
    }
    
    /* Page settings for thermal printer */
    @page {
      size: 80mm auto;
      margin: 0 !important;
    }
    
    /* Hide all buttons and dialogs */
    button, .dialog-actions, .dialog-header, .dialog-footer {
      display: none !important;
    }
    
    /* Remove gradients and fancy backgrounds */
    #invoice-content > div {
      background: white !important;
      border: none !important;
      box-shadow: none !important;
      padding: 2mm !important;
      margin: 0 !important;
    }
    
    /* Compact spacing */
    h1, h2, h3 {
      margin: 2mm 0 !important;
      font-size: 12pt !important;
    }
    
    p, span, div {
      font-size: 10pt !important;
    }
    
    /* Ensure no page breaks */
    #invoice-content {
      page-break-inside: avoid;
    }
    
    /* Compact table layout */
    .space-y-2 > div {
      margin: 1mm 0 !important;
      padding: 1mm !important;
    }
  }
`;

interface InvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: Store;
  entries: CartEntry[];
  customerName: string;
  customerPhone: string;
  orderId: string;
  customerType?: "customer" | "waiter";
  phoneType?: "phone" | "table";
  totalAmount?: number;
}

export function InvoiceModal({
  open,
  onOpenChange,
  store,
  entries,
  customerName,
  customerPhone,
  orderId,
  customerType = "customer",
  phoneType = "phone",
  totalAmount,
}: InvoiceModalProps) {
  const { t } = useI18n();
  // Use passed totalAmount if available, otherwise calculate from entries
  const total = totalAmount !== undefined ? totalAmount : entries.reduce((sum, e) => {
    const price = parseFloat(String(e.product.price)) || 0;
    const qty = parseFloat(String(e.quantity)) || 0;
    return sum + (price * qty);
  }, 0);

  // Inject thermal print styles
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = thermalPrintStyles;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, []);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPDF = () => {
    // Use browser's print to PDF feature
    window.print();
  };

  const handleClose = () => {
    // Don't auto-close when viewing invoice
    onOpenChange(false);
  };

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-gradient-to-br from-purple-50 via-pink-50 to-orange-50">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 bg-clip-text text-transparent">
            {t("invoice.title")} #{orderId.slice(0, 8)}
          </DialogTitle>
        </DialogHeader>

        <div id="invoice-content" className="space-y-6 p-6 bg-white rounded-xl shadow-lg">
          {/* Header */}
          <div className="flex items-center justify-between border-b-2 border-purple-200 pb-4">
            <div className="flex items-center gap-4">
              {store.logo_url && (
                <img
                  src={store.logo_url || FALLBACK_IMAGES.logo}
                  alt={store.name}
                  className="w-20 h-20 object-contain rounded-lg"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = FALLBACK_IMAGES.logo;
                  }}
                />
              )}
              <div>
                <h2 className="text-2xl font-bold text-purple-700">{store.name || t("invoice.title")}</h2>
                <p className="text-sm text-gray-600" dir="ltr">{store.phone || "--"}</p>
                <p className="text-sm text-gray-600">{store.address || ""}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm text-gray-500">{t("invoice.orderNumber")}</p>
              <p className="text-lg font-bold text-purple-600">{orderId.slice(0, 8)}</p>
            </div>
          </div>

          {/* Customer Info */}
          <div className="bg-gradient-to-r from-purple-100 to-pink-100 rounded-lg p-4">
            <h3 className="font-bold text-purple-900 mb-2">{t("invoice.customerInfo")}</h3>
            <div className="grid grid-cols-2 gap-2 text-sm">
              {phoneType === 'table' ? (
                // Dine-in / Table order - show only table info
                <>
                  <div className="col-span-2">
                    <span className="text-purple-800 font-medium">{t("invoice.type")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">{t("orders.phone.table")}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-purple-800 font-medium">{t("invoice.tableType")}:</span>
                    <span className="font-semibold ml-2 text-gray-900" dir="ltr">{customerPhone}</span>
                  </div>
                </>
              ) : (
                // Delivery / Takeaway / Phone order - show name and phone
                <>
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.name")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">{customerName}</span>
                  </div>
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.phone")}:</span>
                    <span className="font-semibold ml-2 text-gray-900" dir="ltr">{customerPhone}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-purple-800 font-medium">{t("invoice.type")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">
                      {customerType === 'waiter' ? t("invoice.waiter") : t("invoice.customer")}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Items */}
          <div>
            <h3 className="font-bold text-purple-700 mb-3 text-lg">{t("invoice.orderDetails")}</h3>
            <div className="space-y-2">
              {entries.map((entry, index) => {
                const price = parseFloat(String(entry.product.price)) || 0;
                const qty = parseFloat(String(entry.quantity)) || 0;
                const lineTotal = price * qty;
                return (
                  <div
                    key={entry.product.id}
                    className="flex items-center justify-between p-3 bg-gradient-to-r from-orange-50 to-yellow-50 rounded-lg border border-orange-200"
                  >
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{entry.product.title}</p>
                      <p className="text-sm text-gray-600">
                        {price.toFixed(2)} DH × {qty}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-purple-600">
                        {lineTotal.toFixed(2)} DH
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Total */}
          <div className="bg-gradient-to-r from-purple-600 to-pink-600 rounded-xl p-6 text-white">
            <div className="flex items-center justify-between">
              <span className="text-xl font-semibold">{t("invoice.total")}</span>
              <span className="text-3xl font-bold">{total.toFixed(2)} DH</span>
            </div>
          </div>

          {/* Footer */}
          <div className="text-center text-sm text-gray-500 pt-4 border-t">
            <p>{t("invoice.thankYou")}</p>
            <p className="mt-1">{store.name || t("invoice.title")} - <span dir="ltr">{store.phone || "--"}</span></p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 pt-4">
          <Button
            onClick={handlePrint}
            className="flex-1 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700"
          >
            <Printer className="h-5 w-5 mr-2" />
            {t("invoice.print")}
          </Button>
          <Button
            onClick={handleDownloadPDF}
            variant="outline"
            className="flex-1 border-purple-600 text-purple-600 hover:bg-purple-50"
          >
            <Download className="h-5 w-5 mr-2" />
            {t("invoice.exportPdf")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
