import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Package } from "lucide-react";
import { useLocation } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/i18n/I18nProvider";
import { useServerEvents } from "@/hooks/useServerEvents";

type ProductRow = {
  id: string;
  name: string;
  sku: string;
  stock_pieces: number;
  low_stock_alert?: number;
  expiry_date?: string | null;
};

function parseIso(d: string | null | undefined): number | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    return null;
  }

  const t = new Date(`${d}T12:00:00`).getTime();

  return Number.isNaN(t) ? null : t;
}

export function StockRadarTicker() {
  const { token, isApproved, approvedModules, isAdmin } = useAuth();
  const { t } = useI18n();
  const { pathname } = useLocation();

  const [items, setItems] = useState<string[]>([]);

  const requestIdRef = useRef(0);
  const lastFetchRef = useRef(0);

  // Simple debounce helper
  function debounce<T extends (...args: any[]) => any>(func: T, wait: number): (...args: Parameters<T>) => void {
    let timeout: number | undefined;
    return function(this: any, ...args: Parameters<T>) {
      const context = this;
      clearTimeout(timeout);
      timeout = window.setTimeout(() => func.apply(context, args), wait);
    };
  }

  const canInv =
    isAdmin ||
    (isApproved && approvedModules.includes("inventory"));

  // Only show and run when in inventory section
  const isInInventory = pathname.startsWith("/app/inventory");

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    if (!token || !canInv) {
      setItems([]);
      return;
    }

    try {
      const r = await api<{ products?: ProductRow[] }>(
        "/inventory/products",
        { token }
      );

      // Prevent an older request from overwriting newer data.
      if (requestId !== requestIdRef.current) {
        return;
      }

      const products = Array.isArray(r?.products) ? r.products : [];

      const now = Date.now();
      const dayMs = 86400000;

      const alerts: string[] = [];

      for (const p of products) {
        if (!p || !p.id) {
          continue;
        }

        const rawTh = p.low_stock_alert;

        const threshold =
          rawTh !== undefined &&
          rawTh !== null &&
          Number.isFinite(Number(rawTh))
            ? Math.max(0, Number(rawTh))
            : 10;

        const stock = Number(p.stock_pieces);

        if (Number.isFinite(stock) && stock <= threshold) {
          alerts.push(
            t("radar.lowStockLine")
              .replace("{name}", p.name ?? "")
              .replace("{n}", String(stock))
          );
        }

        const exp = parseIso(p.expiry_date ?? null);

        if (exp !== null) {
          const days = Math.ceil((exp - now) / dayMs);

          if (days < 0) {
            alerts.push(
              t("radar.expiredLine").replace("{name}", p.name ?? "")
            );
          } else if (days <= 14) {
            alerts.push(
              t("radar.expiringSoonLine")
                .replace("{name}", p.name ?? "")
                .replace("{d}", String(days))
            );
          }
        }
      }

      // Remove duplicate alert messages.
      const uniqueAlerts = Array.from(new Set(alerts));

      setItems(uniqueAlerts);
    } catch {
      if (requestId === requestIdRef.current) {
        setItems([]);
      }
    }
  }, [token, canInv, t]);

  useEffect(() => {
    // Only run when in inventory section
    if (!isInInventory) {
      return;
    }

    void load();

    // Use SSE for realtime stock alerts instead of polling
    useServerEvents({
      table: 'inventory_products',
      enabled: !!token && canInv,
      skipWhenHidden: true, // Don't reload when tab is hidden
      onUpdate: debounce(() => {
        const now = Date.now();
        const lastFetch = lastFetchRef.current;
        // Throttle to minimum 30 seconds between reloads
        if (now - lastFetch < 30000) {
          return;
        }
        lastFetchRef.current = now;
        void load();
      }, 5000),
      onInsert: debounce(() => {
        const now = Date.now();
        const lastFetch = lastFetchRef.current;
        if (now - lastFetch < 30000) {
          return;
        }
        lastFetchRef.current = now;
        void load();
      }, 5000),
    });

    return () => {
      // Cleanup handled by useServerEvents
    };
  }, [load, isInInventory, token, canInv]);

  const text = useMemo(() => {
    if (!canInv) {
      return "";
    }

    if (items.length === 0) {
      return t("radar.allOk");
    }

    return items.join("  •  ");
  }, [canInv, items, t]);

  if (!token || !canInv || !isInInventory) {
    return null;
  }

  return (
    <div
      className="relative overflow-hidden border-b border-cyan-500/25 bg-black/40 print:hidden"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] sm:text-xs">
        <Package
          className="size-3.5 shrink-0 text-cyan-400"
          aria-hidden
        />

        <AlertTriangle
          className="size-3.5 shrink-0 text-amber-400"
          aria-hidden
        />

        <p className="shrink-0 font-bold text-slate-500">
          {t("radar.badge")}
        </p>
      </div>

      <div className="relative h-7 overflow-hidden">
        <div
          className="animate-stock-ticker whitespace-nowrap px-4 text-[11px] font-medium text-transparent drop-shadow-[0_0_8px_rgba(34,211,238,0.45)] bg-clip-text bg-gradient-to-r from-cyan-300 via-fuchsia-300 to-cyan-300 sm:text-xs"
          aria-label={text}
        >
          <span
            key="stock-radar-primary"
            className="inline-block pe-24"
          >
            {text}
          </span>

          <span
            key="stock-radar-clone"
            className="inline-block pe-24"
            aria-hidden="true"
          >
            {text}
          </span>
        </div>
      </div>

      <p className="px-3 pb-1 text-[9px] leading-tight text-slate-600">
        {t("radar.privacyNote")}
      </p>
    </div>
  );
}
