import type { SectionId } from "./sections";

/** كل معرفات الوحدات المتاحة في اشتراك SaaS */
export const ALL_SAAS_MODULE_IDS: SectionId[] = [
  "hr",
  "law",
  "acc",
  "edu",
  "inventory",
  "members",
  "company",
  "academy",
  "gov",
  "legal_ai",
  "transport_logistics",
  "delivery_hub",
  "chat",
  "edu_print",
  "tools",
  "reminders",
  "auto_real_estate",
];

/** تجربة 5 أيام — كل الأقسام عدا التأشيرة */
export const TRIAL_MODULE_IDS: SectionId[] = ALL_SAAS_MODULE_IDS.filter(
  (m) => m !== "visa"
);

export type BillingPeriod = "monthly" | "yearly";

export type PlanAccent =
  | "emerald"
  | "sky"
  | "violet"
  | "amber"
  | "rose"
  | "cyan"
  | "fuchsia";

export type PlanOption = {
  id: string;
  labelKey: string;
  blurbKey: string;
  /** سعر الشهر بالدرهم */
  priceMonthlyDh: number;
  /** سعر السنة بالدرهم */
  priceYearlyDh: number;
  modules: SectionId[];
  accent: PlanAccent;
  /** يُعرض في الصفحة الرئيسية كخطة مميزة */
  spotlight?: boolean;
  /** يُعرض فقط للسوبر أدمن */
  superAdminOnly?: boolean;
};

/**
 * خطط المنصة — كل مشترك يستفيد من المراسلات الداخلية + واتساب الإدارة (يُدمج في approvedModules)
 * رادار التأشيرة: مدمج في libraries_plus و enterprises_schools بدون موافقة إضافية
 */
export const PLAN_OPTIONS: PlanOption[] = [
  {
    id: "enterprises_schools",
    labelKey: "plan.enterprisesSchools",
    blurbKey: "plan.enterprisesSchools.blurb",
    priceMonthlyDh: 999,
    priceYearlyDh: 8000,
    accent: "amber",
    spotlight: true,
    modules: [...ALL_SAAS_MODULE_IDS, "contracts"],
  },
  {
    id: "lawyers",
    labelKey: "plan.lawyers",
    blurbKey: "plan.lawyers.blurb",
    priceMonthlyDh: 599,
    priceYearlyDh: 5000,
    accent: "rose",
    modules: ["lawyer", "legal_ai", "law", "members", "acc", "hr", "inventory", "reminders", "chat"],
  },
  {
    id: "libraries_base",
    labelKey: "plan.librariesBase",
    blurbKey: "plan.librariesBase.blurb",
    priceMonthlyDh: 399,
    priceYearlyDh: 3830,
    accent: "cyan",
    modules: ["legal_ai", "gov", "chat"],
  },
  {
    id: "libraries_plus",
    labelKey: "plan.librariesPlus",
    blurbKey: "plan.librariesPlus.blurb",
    priceMonthlyDh: 599,
    priceYearlyDh: 5000,
    accent: "fuchsia",
    modules: ["legal_ai", "inventory", "acc", "gov", "chat", "reminders"],
  },
  {
    id: "cars_real_estate",
    labelKey: "plan.carsRealEstate",
    blurbKey: "plan.carsRealEstate.blurb",
    priceMonthlyDh: 399,
    priceYearlyDh: 3830,
    accent: "emerald",
    modules: ["auto_real_estate", "chat", "reminders"],
  },
  {
    id: "retail",
    labelKey: "plan.retail",
    blurbKey: "plan.retail.blurb",
    priceMonthlyDh: 399,
    priceYearlyDh: 3830,
    accent: "emerald",
    modules: ["inventory", "acc", "members", "chat", "transport_logistics"],
  },
  {
    id: "retail_pro",
    labelKey: "plan.retailPro",
    blurbKey: "plan.retailPro.blurb",
    priceMonthlyDh: 799,
    priceYearlyDh: 7670,
    accent: "rose",
    modules: ["inventory", "delivery_hub", "acc", "members", "chat", "auto_real_estate", "transport_logistics", "contracts"],
  },
  {
    id: "delivery_hub_only",
    labelKey: "plan.deliveryHubOnly",
    blurbKey: "plan.deliveryHubOnly.blurb",
    priceMonthlyDh: 200,
    priceYearlyDh: 2000,
    accent: "emerald",
    modules: ["delivery_hub", "chat"],
  },
  {
    id: "delivery_hub_starter",
    labelKey: "plan.deliveryHubStarter",
    blurbKey: "plan.deliveryHubStarter.blurb",
    priceMonthlyDh: 100,
    priceYearlyDh: 1200,
    accent: "sky",
    modules: ["delivery_hub", "chat"],
  },
  {
    id: "institutes",
    labelKey: "plan.institutes",
    blurbKey: "plan.institutes.blurb",
    priceMonthlyDh: 299,
    priceYearlyDh: 2870,
    accent: "violet",
    modules: [
      "members",
      "academy",
      "chat",
      "acc",
      "edu_print",
      "gov",
      "edu",
      "reminders",
      "inventory",
    ],
  },
  {
    id: "accountants",
    labelKey: "plan.accountants",
    blurbKey: "plan.accountants.blurb",
    priceMonthlyDh: 599,
    priceYearlyDh: 5000,
    accent: "sky",
    modules: [
      "company",
      "members",
      "chat",
      "legal_ai",
      "law",
      "academy",
      "hr",
      "acc",
      "inventory",
      "tools",
      "reminders",
    ],
  },
  {
    id: "visa_premium",
    labelKey: "plan.visaPremium",
    blurbKey: "plan.visaPremium.blurb",
    priceMonthlyDh: 100,
    priceYearlyDh: 1000,
    accent: "violet",
    modules: ["visa"],
    superAdminOnly: true,
  },
];

/** إضافة رادار التأشيرة (Premium) — موافقة الأدمن */
export const VISA_PREMIUM_ADDON_DH = 100;
export const VISA_PREMIUM_PLAN_ID = "visa_premium";

/** خطط تتضمن رادار التأشيرة بدون موافقة إضافية */
export const PLANS_WITH_INCLUDED_VISA = new Set(["enterprises_schools"]);

/** خطط خاصة بالسوبر أدمن فقط */
export const SUPER_ADMIN_ONLY_PLANS = new Set(["visa_premium"]);

/** خطط للمستخدمين العاديين (استبعاد خطط السوبر أدمن) */
export const PUBLIC_PLAN_OPTIONS = PLAN_OPTIONS.filter((p) => !p.superAdminOnly);

export function modulesJsonIncludesVisa(modulesJson: string): boolean {
  try {
    const mods = JSON.parse(modulesJson) as string[];
    return Array.isArray(mods) && mods.includes("visa");
  } catch {
    return false;
  }
}

export function planIncludesVisa(planId: string): boolean {
  if (PLANS_WITH_INCLUDED_VISA.has(planId)) return true;
  const plan = PLAN_OPTIONS.find((p) => p.id === planId);
  return Boolean(plan?.modules.includes("visa"));
}

/** خطط قديمة — للعرض في لوحة الإدارة فقط */
export const LEGACY_PLAN_IDS = new Set([
  "simple_commerce",
  "inventory_pro",
  "members_org",
  "full_management",
]);

export function planPriceDh(plan: PlanOption, period: BillingPeriod): number {
  return period === "yearly" ? plan.priceYearlyDh : plan.priceMonthlyDh;
}

/** نسبة التوفير السنوي مقابل 12× شهري */
export function yearlySavingsPercent(plan: PlanOption): number {
  const monthly12 = plan.priceMonthlyDh * 12;
  if (monthly12 <= 0) return 0;
  return Math.round((1 - plan.priceYearlyDh / monthly12) * 100);
}

/** فرق السعر: كم توفر بالدرهم سنوياً مقابل الشهري */
export function yearlySavingsDh(plan: PlanOption): number {
  return plan.priceMonthlyDh * 12 - plan.priceYearlyDh;
}
