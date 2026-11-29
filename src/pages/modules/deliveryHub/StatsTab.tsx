/** تبويب إحصائيات المبيعات — لوحة KPI ملونة + رسم بياني + تصدير PDF/Excel حقيقي. */
import { useMemo, useState, useEffect } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DollarSign,
  CheckCircle2,
  TrendingUp,
  Clock,
  XCircle,
  Wallet,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Package,
  AlertTriangle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { type Order, type Store, type StockAlert, type OrderStatus } from "@/lib/deliveryHub/types";
import { buildSalesReport, exportDeliveryHubSalesExcel, exportDeliveryHubSalesPdf } from "@/lib/deliveryHub/reportExport";
import { getStockAlerts as fetchStockAlerts } from "@/lib/deliveryHub/api";
import { useI18n } from "@/i18n/I18nProvider";

export function StatsTab({ store, orders }: { store: Store; orders: Order[] }) {
  const { t } = useI18n();
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [resettingStock, setResettingStock] = useState(false);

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

  const KPI_CARDS = useMemo(() => [
    { key: "revenueToday", label: t("stats.revenueToday"), icon: DollarSign, gradient: "from-emerald-500 to-teal-500", suffix: " DH" },
    { key: "revenueWeek", label: t("stats.revenueWeek"), icon: TrendingUp, gradient: "from-sky-500 to-indigo-500", suffix: " DH" },
    { key: "revenueMonth", label: t("stats.revenueMonth"), icon: Wallet, gradient: "from-fuchsia-500 to-purple-600", suffix: " DH" },
    { key: "averageOrderValue", label: t("stats.averageOrderValue"), icon: TrendingUp, gradient: "from-orange-500 to-amber-500", suffix: " DH" },
  ], [t]);

  const report = useMemo(() => buildSalesReport(orders), [orders]);

  useEffect(() => {
    async function loadStockAlerts() {
      try {
        console.log("Loading stock alerts for store:", store.id);
        const alerts = await fetchStockAlerts(store.id);
        console.log("Stock alerts loaded:", alerts);
        setStockAlerts(alerts);
      } catch (err) {
        console.error("Failed to load stock alerts:", err);
        toast.error(t("stats.error.loadAlerts"));
      }
    }
    loadStockAlerts();
  }, [store.id]);

  async function handleResetStock() {
    const token = localStorage.getItem("idara_token");
    if (!token) {
      toast.error("يجب تسجيل الدخول");
      return;
    }
    setResettingStock(true);
    try {
      const res = await fetch("/api/delivery-hub/reset-stock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) throw new Error(t("stats.error.resetStock"));
      const data = await res.json();
      toast.success(t("stats.success.resetStock", { count: data.updated }));
      // Reload stock alerts
      const alerts = await fetchStockAlerts(store.id);
      setStockAlerts(alerts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("stats.error.resetStockFailed"));
    } finally {
      setResettingStock(false);
    }
  }

  const topProduct = report.topProducts[0]?.title ?? "—";
  const topProductQty = report.topProducts[0]?.quantity ?? 0;

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      await exportDeliveryHubSalesPdf(store, orders, report);
      toast.success(t("stats.success.exportPdf"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("stats.error.exportPdf"));
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportExcel() {
    setExportingExcel(true);
    try {
      await exportDeliveryHubSalesExcel(store, orders, report);
      toast.success(t("stats.success.exportExcel"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("stats.error.exportExcel"));
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-gradient-to-l from-slate-900 to-slate-950 p-4">
        <div>
          <h3 className="text-lg font-bold text-white">{t("stats.title")}</h3>
          <p className="text-sm text-slate-400">{t("stats.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleExportPdf} disabled={exportingPdf} className="bg-red-600 hover:bg-red-500">
            {exportingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
            {t("stats.exportPdf")}
          </Button>
          <Button onClick={handleExportExcel} disabled={exportingExcel} className="bg-emerald-600 hover:bg-emerald-500">
            {exportingExcel ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            {t("stats.exportExcel")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {KPI_CARDS.map((kpi) => {
          const Icon = kpi.icon;
          const value = report[kpi.key];
          return (
            <Card key={kpi.key} className="overflow-hidden border-0">
              <div className={`bg-gradient-to-br ${kpi.gradient} p-4`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-white/90">{kpi.label}</span>
                  <Icon className="h-5 w-5 text-white/90" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">
                  {value.toFixed(2)}
                  {kpi.suffix}
                </p>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm text-slate-400">{t("stats.completedOrders")}</CardTitle>
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-white">{report.completedOrders}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm text-slate-400">{t("stats.activeOrders")}</CardTitle>
            <Clock className="h-5 w-5 text-sky-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-white">{report.activeOrders}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm text-slate-400">{t("stats.cancelledOrders")}</CardTitle>
            <XCircle className="h-5 w-5 text-rose-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-white">{report.cancelledOrders}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm text-slate-400">{t("stats.topProduct")}</CardTitle>
            <TrendingUp className="h-5 w-5 text-orange-400" />
          </CardHeader>
          <CardContent>
            <p className="truncate text-xl font-bold text-white">{topProduct}</p>
            {topProductQty > 0 && <p className="text-xs text-slate-500">{topProductQty} {t("stats.unitsSold")}</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("stats.revenue7Days")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.dailyRevenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="day" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, color: "#fff" }}
                  formatter={(value: number) => [`${value.toFixed(2)} DH`, t("stats.revenue")]}
                />
                <Bar dataKey="revenue" fill="#fb923c" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("stats.orderDistribution")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(["pending", "preparing", "delivering", "completed", "cancelled"] as OrderStatus[]).map((status) => {
              const count = report.statusCounts[status] ?? 0;
              const total = orders.length || 1;
              const pct = Math.round((count / total) * 100);
              return (
                <div key={status} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-300">{getStatusLabel(status)}</span>
                    <span className="text-slate-400">{count}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-orange-500 to-amber-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("stats.topProducts")}</CardTitle>
          </CardHeader>
          <CardContent>
            {report.topProducts.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">{t("stats.noSales")}</p>
            ) : (
              <div className="space-y-2">
                {report.topProducts.slice(0, 5).map((p, idx) => (
                  <div
                    key={p.title}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-500/20 text-xs font-bold text-orange-300">
                        {idx + 1}
                      </span>
                      <span className="text-sm text-white">{p.title}</span>
                    </div>
                    <div className="text-right text-xs text-slate-400">
                      <p>{p.quantity} {t("stats.units")}</p>
                      <p className="font-semibold text-emerald-400">{p.revenue.toFixed(2)} DH</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Package className="h-5 w-5 text-orange-400" />
            {t("stats.stockAlerts")}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleResetStock}
              disabled={resettingStock}
              className="text-xs"
            >
              {resettingStock ? <Loader2 className="h-3 w-3 animate-spin" /> : t("stats.resetStock")}
            </Button>
            <div className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-slate-800 to-slate-900 px-3 py-1 border border-slate-700">
              <div className={`flex items-center gap-1 text-xs font-semibold ${stockAlerts.filter(a => a.status === "out").length > 0 ? "text-red-400" : stockAlerts.filter(a => a.status === "low").length > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                {stockAlerts.filter(a => a.status === "out").length > 0 && <AlertTriangle className="h-3 w-3" />}
                <span>{stockAlerts.filter(a => a.status === "out").length} {t("stats.outOfStock")}</span>
              </div>
              <span className="text-slate-600">|</span>
              <div className={`flex items-center gap-1 text-xs font-semibold ${stockAlerts.filter(a => a.status === "low").length > 0 ? "text-amber-400" : "text-slate-400"}`}>
                {stockAlerts.filter(a => a.status === "low").length > 0 && <AlertTriangle className="h-3 w-3" />}
                <span>{stockAlerts.filter(a => a.status === "low").length} {t("stats.lowStock")}</span>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {stockAlerts.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t("stats.allStockGood")}</p>
          ) : (
            <div className="space-y-2">
              {stockAlerts.map((alert) => (
                <div
                  key={alert.product_id}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                    alert.status === "out"
                      ? "border-red-500/50 bg-red-950/20"
                      : alert.status === "low"
                      ? "border-amber-500/50 bg-amber-950/20"
                      : "border-emerald-500/50 bg-emerald-950/20"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {alert.status === "out" ? (
                      <AlertTriangle className="h-4 w-4 text-red-400" />
                    ) : alert.status === "low" ? (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    ) : (
                      <Package className="h-4 w-4 text-emerald-400" />
                    )}
                    <div className="flex flex-col">
                      <span className="text-sm text-white">{alert.product_title}</span>
                      {alert.product_sku && (
                        <span className="text-xs text-slate-400">{alert.product_sku}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <p className="text-slate-400">{t("stats.quantity")}: {alert.current_quantity}</p>
                    <p className="text-slate-500">{t("stats.minThreshold")}: {alert.low_stock_threshold}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
