/** نافذة تأكيد الطلب السريع — express checkout with GPS + WhatsApp fallback. */
import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, MapPin, MessageCircle, Rocket } from "lucide-react";
import { placeOrder } from "@/lib/deliveryHub/api";
import { buildWhatsAppLink, buildWhatsAppOrderMessage } from "@/lib/deliveryHub/whatsapp";
import type { Store } from "@/lib/deliveryHub/types";
import type { CartEntry } from "./CartDrawer";
import { useBackgroundGps } from "@/hooks/useBackgroundGps";
import { InvoiceModal } from "./InvoiceModal";
import { useI18n } from "@/i18n/I18nProvider";

export function CheckoutModal({
  open,
  onOpenChange,
  store,
  entries,
  onOrderPlaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: Store;
  entries: CartEntry[];
  onOrderPlaced: (orderId: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [customerType, setCustomerType] = useState<"customer" | "waiter">("customer");
  const [phoneType, setPhoneType] = useState<"phone" | "table">("phone");
  const [showInvoice, setShowInvoice] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  const total = entries.reduce((sum, e) => sum + e.product.price * e.quantity, 0);

  // GPS tracking during checkout (silent, continuous)
  useBackgroundGps({
    enabled: open && !!phone, // Track when checkout modal is open and phone is entered
    interval: 30000, // Update every 30 seconds
    enableHighAccuracy: false, // Use lower accuracy for faster response
    context: 'store-checkout',
    phoneNumber: phone.trim(), // Track by phone number for individual customer tracking
  });

  function handleLocate() {
    if (!navigator.geolocation) {
      toast.error("المتصفح لا يدعم تحديد الموقع");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setAddress((prev) => prev || `الموقع: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        setLocating(false);
        toast.success("تم تحديد موقعك ✅");
      },
      () => {
        setLocating(false);
        toast.error("تعذر تحديد الموقع — تحقق من صلاحيات الموقع");
      }
    );
  }

  function validate(): boolean {
    if (!name.trim()) {
      toast.error(t("checkout.error.nameRequired") || "الرجاء إدخال اسم الزبون");
      return false;
    }
    if (!phone.trim()) {
      toast.error(t("checkout.error.phoneRequired") || "الرجاء إدخال رقم الهاتف");
      return false;
    }
    if (entries.length === 0) {
      toast.error(t("checkout.error.emptyCart") || "السلة فارغة");
      return false;
    }
    return true;
  }

  async function handleSubmit() {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const orderId = await placeOrder({
        store_id: store.id,
        customer_name: name.trim(),
        customer_phone: phone.trim(),
        address: address.trim(),
        notes: notes.trim(),
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        customer_type: customerType,
        phone_type: phoneType,
        items: entries.map((e) => ({
          product_id: e.product.id,
          title: e.product.title,
          price: e.product.price,
          quantity: e.quantity,
        })),
      });
      localStorage.setItem("deliveryHub:lastOrderId", orderId);
      setOrderId(orderId);
      setShowInvoice(true);
      toast.success(t("checkout.confirmSuccess"));
      onOrderPlaced(orderId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("checkout.error.failed") || "تعذر إرسال الطلب");
    } finally {
      setSubmitting(false);
    }
  }

  // Don't auto-close invoice when order is confirmed
  function handleInvoiceClose() {
    setShowInvoice(false);
  }

  function handleWhatsAppOrder() {
    if (!validate()) return;
    const message = buildWhatsAppOrderMessage(
      store,
      entries.map((e) => ({ title: e.product.title, price: e.product.price, quantity: e.quantity })),
      { name, phone, address }
    );
    const link = buildWhatsAppLink(store.whatsapp ?? store.phone, message);
    window.open(link, "_blank", "noopener,noreferrer");
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("checkout.title")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{t("checkout.customerName")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("checkout.namePlaceholder")} />
            </div>
            <div className="grid gap-2">
              <Label>{t("checkout.customerType")}</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={customerType === "customer" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setCustomerType("customer")}
                  className="flex-1"
                >
                  {t("checkout.customer")}
                </Button>
                <Button
                  type="button"
                  variant={customerType === "waiter" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setCustomerType("waiter")}
                  className="flex-1"
                >
                  {t("checkout.waiter")}
                </Button>
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{t("checkout.phoneType")}</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={phoneType === "phone" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPhoneType("phone")}
                  className="flex-1"
                >
                  {t("checkout.phone")}
                </Button>
                <Button
                  type="button"
                  variant={phoneType === "table" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPhoneType("table")}
                  className="flex-1"
                >
                  {t("checkout.table")}
                </Button>
              </div>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={phoneType === "phone" ? "06XXXXXXXX" : t("checkout.tablePlaceholder")}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t("checkout.addressNotes")}</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t("checkout.fullAddress")} />
              <Button type="button" variant="outline" size="sm" onClick={handleLocate} disabled={locating}>
                {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
                {t("checkout.autoLocation")}
              </Button>
            </div>
            <div className="grid gap-2">
              <Label>{t("checkout.additionalNotes")}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("checkout.notesPlaceholder")} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800 p-3">
              <span className="text-slate-400">{t("checkout.total")}</span>
              <span className="text-xl font-bold text-white">{total.toFixed(2)} DH</span>
            </div>
          </div>
          <div className="grid gap-2 pt-2">
            <Button size="lg" onClick={handleSubmit} disabled={submitting}>
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Rocket className="h-5 w-5" />}
              {t("checkout.confirmOrder")}
            </Button>
            <Button size="lg" variant="secondary" onClick={handleWhatsAppOrder} disabled={submitting}>
              <MessageCircle className="h-5 w-5" /> {t("checkout.whatsapp")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <InvoiceModal
        open={showInvoice}
        onOpenChange={handleInvoiceClose}
        store={store}
        entries={entries}
        customerName={name}
        customerPhone={phone}
        orderId={orderId || ""}
        customerType={customerType}
        phoneType={phoneType}
      />
    </>
  );
}
