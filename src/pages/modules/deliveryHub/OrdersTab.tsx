/** تبويب رادار الطلبات الحية — Live order kanban board with realtime chime + chat. */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, MessageCircle, Phone, MapPin, ArrowRight, MessageSquare, X, Trash2, Printer, FileText, CheckSquare, Square } from "lucide-react";
import {
  fetchOrders,
  pollStoreOrders,
  updateOrderStatus,
  updateProductStock,
  deleteOrder,
} from "@/lib/deliveryHub/api";
import { playNewOrderChime, playOrderStatusChime } from "@/lib/deliveryHub/chime";
import { ORDER_STATUS_FLOW, type Order, type OrderStatus } from "@/lib/deliveryHub/types";
import { OrderChatModal } from "./ChatModal";
import { useAuth } from "@/context/AuthContext";
import { useServerEvents } from "@/hooks/useServerEvents";
import { useI18n } from "@/i18n/I18nProvider";

const COLUMN_COLORS: Record<OrderStatus, string> = {
  pending: "border-amber-500/40",
  preparing: "border-sky-500/40",
  delivering: "border-fuchsia-500/40",
  completed: "border-emerald-500/40",
  cancelled: "border-red-500/40",
};

function nextStatus(status: OrderStatus): OrderStatus | null {
  const idx = ORDER_STATUS_FLOW.indexOf(status);
  if (idx === -1 || idx === ORDER_STATUS_FLOW.length - 1) return null;
  return ORDER_STATUS_FLOW[idx + 1];
}

function getWhatsAppLink(order: Order, templates: Record<OrderStatus, string>): string {
  const template = templates[order.status] || "";
  if (!template) return "#";
  
  const message = template
    .replace("{customer_name}", order.customer_name)
    .replace("{order_id}", order.id);
  
  const cleanPhone = order.customer_phone.replace(/\D/g, "");
  const encodedMessage = encodeURIComponent(message);
  return `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
}

export function OrdersTab({
  storeId,
  orders,
  onOrdersChange,
  token,
  products,
  onProductsChange,
  store,
}: {
  storeId: string;
  orders: Order[];
  onOrdersChange: (orders: Order[]) => void;
  token: string | null;
  products: any[];
  onProductsChange: (products: any[]) => void;
  store?: any;
}) {
  const { token: authToken } = useAuth();
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [chatOrder, setChatOrder] = useState<Order | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [gpsOrder, setGpsOrder] = useState<Order | null>(null);
  const [gpsDialogOpen, setGpsDialogOpen] = useState(false);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const ordersRef = useRef(orders);
  const fetchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isFetchingRef = useRef(false);
  
  const NEXT_ACTION_LABEL = useMemo(() => ({
    pending: t("orders.action.confirm"),
    preparing: t("orders.action.send"),
    delivering: t("orders.action.finish"),
    completed: "—",
    cancelled: "—",
  }), [t]);
  
  const WHATSAPP_MESSAGE_TEMPLATES = useMemo(() => ({
    pending: t("orders.whatsapp.pending"),
    preparing: t("orders.whatsapp.preparing"),
    delivering: t("orders.whatsapp.delivering"),
    completed: t("orders.whatsapp.completed"),
    cancelled: "",
  }), [t]);
  
  const getStatusLabel = (status: OrderStatus): string => {
    switch (status) {
      case "pending": return t("orders.status.pending");
      case "preparing": return t("orders.status.preparing");
      case "delivering": return t("orders.status.delivering");
      case "completed": return t("orders.status.completed");
      case "cancelled": return t("orders.status.cancelled");
      default: return status;
    }
  };
  
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders, t]);

  // Debounced fetch with SSE-aware logic
  const debouncedFetchOrders = () => {
    if (fetchTimeoutRef.current) {
      clearTimeout(fetchTimeoutRef.current);
    }
    if (isFetchingRef.current) {
      console.log('[OrdersTab] Skipping fetch - already fetching');
      return;
    }

    fetchTimeoutRef.current = setTimeout(() => {
      if (!storeId || !token) return;
      isFetchingRef.current = true;
      console.log('[OrdersTab] Fetching orders...');
      fetchOrders(storeId, token)
        .then((rows) => {
          onOrdersChange(rows);
          setLoading(false);
        })
        .catch((err) => toast.error(err instanceof Error ? err.message : "تعذر تحميل الطلبات"))
        .finally(() => {
          isFetchingRef.current = false;
        });
    }, 300); // 300ms debounce
  };

  // Initial fetch
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchOrders(storeId, token || undefined)
      .then((rows) => {
        if (!cancelled) onOrdersChange(rows);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "تعذر تحميل الطلبات"))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  // Refresh orders when tab becomes visible (reduce unnecessary fetches when hidden)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && storeId && token) {
        console.log('[OrdersTab] Tab visible, refreshing orders...');
        debouncedFetchOrders();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [storeId, token]);

  // Realtime sync for delivery hub orders using SSE (replaces polling and Supabase Realtime)
  useServerEvents({
    table: 'delivery_hub_orders',
    enabled: !!storeId && !!token,
    skipWhenHidden: true, // Don't refetch when tab is hidden
    onUpdate: () => {
      console.log('[SSE] Delivery order updated, refreshing...');
      debouncedFetchOrders();
    },
    onInsert: (payload) => {
      console.log('[SSE] New delivery order, refreshing...');
      debouncedFetchOrders();
      playNewOrderChime();
      toast.success(`طلب جديد من ${payload.row?.customer_name || 'عميل'} 🔔`);
    },
    onDelete: () => {
      console.log('[SSE] Delivery order deleted, refreshing...');
      debouncedFetchOrders();
    }
  });

  const columns = useMemo(() => {
    const groups: Record<OrderStatus, Order[]> = {
      pending: [],
      preparing: [],
      delivering: [],
      completed: [],
      cancelled: [],
    };
    for (const order of orders) {
      (groups[order.status] ?? groups.pending).push(order);
    }
    return groups;
  }, [orders]);

  async function handleAdvance(order: Order) {
    const next = nextStatus(order.status);
    if (!next || !token) return;
    setUpdatingId(order.id);
    try {
      await updateOrderStatus(token, order.id, next);
      onOrdersChange(orders.map((o) => (o.id === order.id ? { ...o, status: next } : o)));
      toast.success(t("orders.status.updated", { status: getStatusLabel(next) }));
      
      // Play sound alert for status changes
      if (next === "preparing" || next === "delivering") {
        playOrderStatusChime();
      }

      // Deduct stock when order is completed
      if (next === "completed" && order.order_items) {
        for (const item of order.order_items) {
          if (item.product_id) {
            try {
              // Find current product to get its stock
              const currentProduct = products.find(p => p.id === item.product_id);
              if (currentProduct) {
                const currentStock = currentProduct.stock_quantity || 0;
                const newStock = Math.max(0, currentStock - item.quantity);

                if (newStock !== currentStock) {
                  const updatedProduct = await updateProductStock(token, item.product_id, newStock);
                  // Update products list with the new stock
                  onProductsChange(products.map(p => p.id === item.product_id ? updatedProduct : p));
                }
              }
            } catch (err) {
              console.error("Failed to update stock:", err);
              toast.error(`فشل تحديث مخزون المنتج: ${item.title}`);
            }
          }
        }

        // Show invoice dialog and total when order is completed
        setInvoiceOrder({ ...order, status: next });
        setInvoiceOpen(true);
        toast.success(`الإجمالي: ${(order.total_amount || 0).toFixed(2)} DH`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر تحديث الحالة");
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleCancel(order: Order) {
    if (!token) return;
    setUpdatingId(order.id);
    try {
      await updateOrderStatus(token, order.id, "cancelled");
      onOrdersChange(orders.map((o) => (o.id === order.id ? { ...o, status: "cancelled" } : o)));
      toast.success(`تم إلغاء الطلب ❌`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر إلغاء الطلب");
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleDelete(order: Order) {
    if (!token) return;
    if (!confirm("هل أنت متأكد من حذف هذا الطلب؟ لا يمكن التراجع عن هذا الإجراء.")) return;
    setUpdatingId(order.id);
    try {
      await deleteOrder(token, order.id);
      onOrdersChange(orders.filter((o) => o.id !== order.id));
      toast.success(`تم حذف الطلب بنجاح`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر حذف الطلب");
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleBulkDelete(status: OrderStatus, orderIds?: string[]) {
    if (!token) return;
    const idsToDelete = orderIds || Array.from(selectedOrderIds);
    const ordersToDelete = orders.filter(o => o.status === status && idsToDelete.includes(o.id));
    if (ordersToDelete.length === 0) {
      toast.error("يرجى تحديد طلب واحد على الأقل للحذف");
      return;
    }
    if (!confirm(`هل أنت متأكد من حذف ${ordersToDelete.length} طلب؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setBulkDeleting(true);
    try {
      await Promise.all(ordersToDelete.map(o => deleteOrder(token, o.id)));
      onOrdersChange(orders.filter(o => !idsToDelete.includes(o.id)));
      setSelectedOrderIds(new Set());
      toast.success(`تم حذف ${ordersToDelete.length} طلب بنجاح`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر حذف الطلبات");
    } finally {
      setBulkDeleting(false);
    }
  }

  function toggleSelectAll(status: OrderStatus) {
    const statusOrders = orders.filter(o => o.status === status);
    const allSelected = statusOrders.every(o => selectedOrderIds.has(o.id));
    if (allSelected) {
      // Deselect all
      const newSet = new Set(selectedOrderIds);
      statusOrders.forEach(o => newSet.delete(o.id));
      setSelectedOrderIds(newSet);
    } else {
      // Select all
      const newSet = new Set(selectedOrderIds);
      statusOrders.forEach(o => newSet.add(o.id));
      setSelectedOrderIds(newSet);
    }
  }

  function toggleSelectOrder(orderId: string) {
    const newSet = new Set(selectedOrderIds);
    if (newSet.has(orderId)) {
      newSet.delete(orderId);
    } else {
      newSet.add(orderId);
    }
    setSelectedOrderIds(newSet);
  }

  function handleViewInvoice(order: Order) {
    setInvoiceOrder(order);
    setInvoiceOpen(true);
  }

  function handlePrintInvoice() {
    // Create a new window for printing
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups for printing');
      return;
    }

    const itemsHtml = (invoiceOrder.order_items ?? []).map((item) => {
      const price = parseFloat(String(item.price || item.unit_price || 0)) || 0;
      const qty = parseFloat(String(item.quantity || 0)) || 0;
      const lineTotal = price * qty;
      return `
        <tr>
          <td style="padding: 2px 0;">${item.title || item.product_name}</td>
          <td style="padding: 2px 0; text-align: right;">${qty}</td>
          <td style="padding: 2px 0; text-align: right;">${price.toFixed(2)}</td>
          <td style="padding: 2px 0; text-align: right;">${lineTotal.toFixed(2)}</td>
        </tr>
      `;
    }).join('');

    const total = (invoiceOrder.order_items ?? []).reduce((sum, item) => {
      const price = parseFloat(String(item.price || item.unit_price || 0)) || 0;
      const qty = parseFloat(String(item.quantity || 0)) || 0;
      return sum + (price * qty);
    }, 0);

    const customerTypeLabel = (() => {
      const ct = invoiceOrder.customer_type;
      if (ct === 'waiter' || ct === 'orders.customer.waiter') return t("invoice.waiter");
      if (ct === 'customer' || ct === 'orders.customer.customer') return t("invoice.customer");
      return ct;
    })();

    const phoneTypeLabel = (() => {
      const pt = invoiceOrder.phone_type;
      if (pt === 'table' || pt === 'orders.phone.table') return t("invoice.tableType");
      if (pt === 'phone' || pt === 'orders.phone.phone') return t("invoice.phoneType");
      return pt;
    })();

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Invoice #${invoiceOrder.id.slice(0, 8)}</title>
        <style>
          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }
          body {
            font-family: Arial, sans-serif;
            font-size: 12px;
            width: 80mm;
            padding: 2mm;
            background: white;
          }
          .header {
            text-align: center;
            border-bottom: 1px dashed #000;
            padding-bottom: 5px;
            margin-bottom: 5px;
          }
          .store-name {
            font-size: 16px;
            font-weight: bold;
            margin-bottom: 2px;
          }
          .store-phone {
            font-size: 11px;
            margin-bottom: 2px;
          }
          .order-number {
            font-size: 11px;
            font-weight: bold;
          }
          .section {
            margin-bottom: 5px;
          }
          .section-title {
            font-weight: bold;
            margin-bottom: 2px;
            font-size: 11px;
          }
          .info-row {
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            margin-bottom: 1px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10px;
          }
          th {
            text-align: left;
            border-bottom: 1px dashed #000;
            padding: 2px 0;
            font-size: 10px;
          }
          td {
            padding: 2px 0;
          }
          .total {
            border-top: 1px dashed #000;
            padding-top: 5px;
            margin-top: 5px;
            display: flex;
            justify-content: space-between;
            font-size: 14px;
            font-weight: bold;
          }
          .footer {
            text-align: center;
            margin-top: 10px;
            font-size: 10px;
            border-top: 1px dashed #000;
            padding-top: 5px;
          }
          @media print {
            body {
              width: 80mm;
              margin: 0;
              padding: 2mm;
            }
            @page {
              size: 80mm auto;
              margin: 0;
            }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="store-name">${store?.name || "اسم المتجر"}</div>
          <div class="store-phone">${store?.phone || "--"}</div>
          <div class="order-number">${t("invoice.orderNumber")}: ${invoiceOrder.id.slice(0, 8)}</div>
        </div>

        <div class="section">
          <div class="section-title">${t("invoice.customerInfo")}</div>
          <div class="info-row">
            <span>${t("invoice.name")}:</span>
            <span>${invoiceOrder.customer_name}</span>
          </div>
          <div class="info-row">
            <span>${t("invoice.phone")}:</span>
            <span>${invoiceOrder.customer_phone}</span>
          </div>
          <div class="info-row">
            <span>${t("invoice.type")}:</span>
            <span>${customerTypeLabel}</span>
          </div>
          <div class="info-row">
            <span>${t("invoice.identifier")}:</span>
            <span>${phoneTypeLabel}</span>
          </div>
        </div>

        <div class="section">
          <div class="section-title">${t("invoice.orderDetails")}</div>
          <table>
            <thead>
              <tr>
                <th>${t("invoice.item") || "Item"}</th>
                <th style="text-align: right;">${t("invoice.qty") || "Qty"}</th>
                <th style="text-align: right;">${t("invoice.price") || "Price"}</th>
                <th style="text-align: right;">${t("invoice.total") || "Total"}</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
        </div>

        <div class="total">
          <span>${t("invoice.total")}:</span>
          <span>${total.toFixed(2)} DH</span>
        </div>

        <div class="footer">
          <div>${t("invoice.thankYou")}</div>
          <div>${store?.name || "اسم المتجر"} - ${store?.phone || "--"}</div>
        </div>
      </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    
    // Wait for content to load then print
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
      {(["pending", "preparing", "delivering", "completed", "cancelled"] as OrderStatus[]).map((status) => (
        <Card key={status} className={`border-2 ${COLUMN_COLORS[status]}`}>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center justify-between text-base">
              <div className="flex items-center gap-2">
                {(status === "completed" || status === "cancelled") && (
                  <button
                    onClick={() => toggleSelectAll(status)}
                    className="hover:text-slate-300 transition-colors"
                    title="تحديد الكل"
                  >
                    {columns[status].length > 0 && columns[status].every(o => selectedOrderIds.has(o.id)) ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                )}
                <span>{getStatusLabel(status)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">{columns[status].length}</Badge>
                {(status === "completed" || status === "cancelled") && (
                  <>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-7 px-3 text-xs font-semibold"
                      disabled={bulkDeleting || selectedOrderIds.size === 0}
                      onClick={() => handleBulkDelete(status)}
                    >
                      {bulkDeleting ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Trash2 className="h-3 w-3 mr-1" />}
                      حذف المحدد ({selectedOrderIds.size})
                    </Button>
                    {columns[status].length > 0 && (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 px-3 text-xs font-semibold bg-red-600 hover:bg-red-700"
                        disabled={bulkDeleting}
                        onClick={() => {
                          if (window.confirm(`هل أنت متأكد من حذف جميع الطلبات ${getStatusLabel(status)}؟`)) {
                            const allOrderIds = columns[status].map(o => o.id);
                            handleBulkDelete(status, allOrderIds);
                          }
                        }}
                      >
                        حذف الكل
                      </Button>
                    )}
                  </>
                )}
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-h-[65vh] overflow-y-auto">
            {columns[status].length === 0 && (
              <p className="text-center text-xs text-slate-600 py-6">لا توجد طلبات</p>
            )}
            {columns[status].map((order, index) => (
              <div key={`${order.id}-${index}`} className={`rounded-xl border bg-slate-950/50 p-3 space-y-2 ${selectedOrderIds.has(order.id) ? "border-emerald-500" : "border-slate-800"}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {(status === "completed" || status === "cancelled") && (
                      <button
                        onClick={() => toggleSelectOrder(order.id)}
                        className="hover:text-slate-300 transition-colors"
                      >
                        {selectedOrderIds.has(order.id) ? (
                          <CheckSquare className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    <p className="font-semibold text-white">{order.customer_name}</p>
                  </div>
                  <span className="text-xs text-slate-500">{(order.total_amount || 0).toFixed(2)} DH</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <div className="flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" /> {order.customer_phone}
                  </div>
                  {order.customer_type && (
                    <Badge variant="outline" className="text-xs">
                      {order.customer_type === 'waiter' ? t("orders.customer.waiter") : t("orders.customer.customer")}
                    </Badge>
                  )}
                  {order.phone_type && (
                    <Badge variant="outline" className="text-xs">
                      {order.phone_type === 'table' ? t("orders.phone.table") : t("orders.phone.phone")}
                    </Badge>
                  )}
                  {order.customer_phone && (
                    <a
                      href={getWhatsAppLink(order, WHATSAPP_MESSAGE_TEMPLATES)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300 transition-colors"
                      title="تواصل عبر واتساب"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                {order.address && (
                  <div className="flex items-center gap-1 text-xs text-slate-400">
                    <MapPin className="h-3.5 w-3.5" /> <span className="truncate">{order.address}</span>
                  </div>
                )}
                <ul className="text-xs text-slate-400 space-y-0.5">
                  {(order.order_items ?? []).map((it) => (
                    <li key={it.id}>
                      {it.title} × {it.quantity}
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2 pt-1">
                  {nextStatus(order.status) && (
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={updatingId === order.id}
                      onClick={() => handleAdvance(order)}
                    >
                      <div className="flex items-center gap-2">
                        {updatingId === order.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" />
                        )}
                        <span>{NEXT_ACTION_LABEL[order.status]}</span>
                      </div>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleViewInvoice(order)}
                    title="عرض الفاتورة"
                  >
                    <FileText className="h-3.5 w-3.5" />
                  </Button>
                  {order.customer_phone && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setGpsOrder(order);
                        setGpsDialogOpen(true);
                      }}
                      title="عرض GPS"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {order.status !== "cancelled" && order.status !== "completed" && (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={updatingId === order.id}
                      onClick={() => handleCancel(order)}
                      title="إلغاء الطلب"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {(order.status === "completed" || order.status === "cancelled") && (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={updatingId === order.id}
                      onClick={() => handleDelete(order)}
                      title="حذف الطلب"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setChatOrder(order)}>
                    <MessageCircle className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      {chatOrder && (
        <OrderChatModal
          open={!!chatOrder}
          onOpenChange={(open) => !open && setChatOrder(null)}
          orderId={chatOrder.id}
          customerName={chatOrder.customer_name}
        />
      )}

      {gpsOrder && (
        <Dialog open={gpsDialogOpen} onOpenChange={setGpsDialogOpen}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-slate-900 border-emerald-500/50">
            <DialogHeader>
              <DialogTitle className="text-emerald-200">
                تتبع GPS - {gpsOrder.customer_name}
              </DialogTitle>
            </DialogHeader>
            {gpsOrder.customer_phone && (
              <div className="bg-slate-800/50 rounded-lg p-4 text-center text-slate-400">
                GPS Tracking Disabled - Feature removed to reduce database egress
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}

      {invoiceOrder && (
        <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-gradient-to-br from-purple-50 via-pink-50 to-orange-50">
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 bg-clip-text text-transparent">
                {t("invoice.title")} #{invoiceOrder.id.slice(0, 8)}
              </DialogTitle>
            </DialogHeader>

            <div id="invoice-content" className="space-y-6 p-6 bg-white rounded-xl shadow-lg">
              {/* Header */}
              <div className="flex items-center justify-between border-b-2 border-purple-200 pb-4">
                <div>
                  <h2 className="text-2xl font-bold text-purple-700">{store?.name || "اسم المتجر"}</h2>
                  <p className="text-sm text-gray-600">رقم الهاتف: <span dir="ltr">{store?.phone || "--"}</span></p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-gray-500">{t("invoice.orderNumber")}</p>
                  <p className="text-lg font-bold text-purple-600">{invoiceOrder.id.slice(0, 8)}</p>
                </div>
              </div>

              {/* Customer Info */}
              <div className="bg-gradient-to-r from-purple-100 to-pink-100 rounded-lg p-4">
                <h3 className="font-bold text-purple-900 mb-2">{t("invoice.customerInfo")}</h3>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.name")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">{invoiceOrder.customer_name}</span>
                  </div>
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.phone")}:</span>
                    <span className="font-semibold ml-2 text-gray-900" dir="ltr">{invoiceOrder.customer_phone}</span>
                  </div>
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.type")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">
                      {(() => {
                        const ct = invoiceOrder.customer_type;
                        if (ct === 'waiter' || ct === 'orders.customer.waiter') return t("invoice.waiter");
                        if (ct === 'customer' || ct === 'orders.customer.customer') return t("invoice.customer");
                        return ct;
                      })()}
                    </span>
                  </div>
                  <div>
                    <span className="text-purple-800 font-medium">{t("invoice.identifier")}:</span>
                    <span className="font-semibold ml-2 text-gray-900">
                      {(() => {
                        const pt = invoiceOrder.phone_type;
                        if (pt === 'table' || pt === 'orders.phone.table') return t("invoice.tableType");
                        if (pt === 'phone' || pt === 'orders.phone.phone') return t("invoice.phoneType");
                        return pt;
                      })()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Items */}
              <div>
                <h3 className="font-bold text-purple-700 mb-3 text-lg">{t("invoice.orderDetails")}</h3>
                <div className="space-y-2">
                  {(invoiceOrder.order_items ?? []).map((item) => {
                    const price = parseFloat(String(item.price || item.unit_price || 0)) || 0;
                    const qty = parseFloat(String(item.quantity || 0)) || 0;
                    const lineTotal = price * qty;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-3 bg-gradient-to-r from-orange-50 to-yellow-50 rounded-lg border border-orange-200"
                      >
                        <div className="flex-1">
                          <p className="font-semibold text-gray-800">{item.title || item.product_name}</p>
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
                  <span className="text-3xl font-bold">
                    {((invoiceOrder.order_items ?? []).reduce((sum, item) => {
                      const price = parseFloat(String(item.price || item.unit_price || 0)) || 0;
                      const qty = parseFloat(String(item.quantity || 0)) || 0;
                      return sum + (price * qty);
                    }, 0)).toFixed(2)} DH
                  </span>
                </div>
              </div>

              {/* Footer */}
              <div className="text-center text-sm text-gray-500 pt-4 border-t">
                <p>{t("invoice.thankYou")}</p>
                <p className="mt-1">{store?.name || "اسم المتجر"} - <span dir="ltr">{store?.phone || "--"}</span></p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-4">
              <Button
                onClick={handlePrintInvoice}
                className="flex-1 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700"
              >
                <Printer className="h-5 w-5 mr-2" />
                {t("invoice.print")}
              </Button>
              <Button
                onClick={handlePrintInvoice}
                variant="outline"
                className="flex-1 border-purple-600 text-purple-600 hover:bg-purple-50"
              >
                <FileText className="h-5 w-5 mr-2" />
                {t("invoice.exportPdf")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
