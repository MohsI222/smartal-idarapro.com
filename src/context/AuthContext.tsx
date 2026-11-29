import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ALL_SAAS_MODULE_IDS, TRIAL_MODULE_IDS } from "@/constants/plans";
import { PUBLIC_SUPER_ADMIN_EMAIL } from "@/constants/publicSuperAdmin";
import { isPrimaryAdminClient } from "@/lib/adminClient";
import { api, ApiError, getDeviceFingerprint } from "@/lib/api";
import { setTrialWatermarkExport } from "@/lib/exportPolicy";


function mapApiError(err: unknown): string {
  if (!(err instanceof Error)) return "خطأ غير معروف";
  /** أخطاء واضحة من الخادم (كلمة مرور، صيغة…) — لا نستبدلها برسالة عامة */
  if (err instanceof ApiError) {
    const st = err.status;
    const msg = err.message;
    if (st === 401 || st === 400 || st === 403 || st === 422 || st === 429) {
      return msg;
    }
    if (st === 500 || st === 502 || st === 504) {
      const lower = (msg || "").toLowerCase();
      if (lower.includes("internal server error") || msg === "") {
        return "خطأ في الخادم — تحقق من اتصال قاعدة البيانات والمتغيرات على الخادم.";
      }
      return msg;
    }
    if (st === 503) {
      return msg.includes("قاعدة البيانات") ? msg : "الخادم مشغول أو قاعدة البيانات غير متاحة — حاول لاحقاً.";
    }
    if (msg.includes("Received HTML") || msg.includes("VITE_API_URL")) {
      return "خادم التطبيق غير متاح حالياً — تحقق من إعدادات النشر أو تواصل مع الدعم.";
    }
    return msg;
  }
  const m = err.message;
  if (
    m.includes("Received HTML") ||
    m.includes("VITE_API_URL") ||
    m.includes("Failed to fetch") ||
    m.includes("NetworkError") ||
    m.includes("Load failed") ||
    m.includes("Network request failed") ||
    m.toLowerCase().includes("cors")
  ) {
    if (import.meta.env.DEV) {
      return "الخادم الخلفي غير يعمل أو البروكسي لا يصل — نفّذ من الجذر: npm run dev (يجب أن يعمل Express على المنفذ 4000 وليس vite وحده).";
    }
    return "خادم التطبيق غير متاح حالياً — تحقق من إعدادات النشر أو تواصل مع الدعم.";
  }
  return m;
}

export type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  whatsapp?: string | null;
  referral_code?: string | null;
  trial_ends_at?: string | null;
  visa_unlock_approved?: number | boolean;
  visa_unlock_requested_at?: string | null;
  account_locked?: boolean;
  /** رصيد تجريبي للاختبار والذكاء الاصطناعي (افتراضي الخادم 1000) */
  trial_balance?: number;
};

export type SubscriptionRow = {
  id: string;
  plan_id: string;
  modules: string;
  payment_method: string;
  status: string;
  created_at: string;
  ends_at?: string | null;
};

type MeResponse = {
  user: User;
  subscription: SubscriptionRow | null;
  devices: { id: string; fingerprint: string; label: string | null; last_seen: string }[];
  maxDevices: number;
};

type AuthContextValue = {
  token: string | null;
  user: User | null;
  subscription: SubscriptionRow | null;
  devices: MeResponse["devices"];
  maxDevices: number;
  loading: boolean;
  refresh: () => Promise<void>;
  /** يحدّث الرمز من تدفقات مثل `/auth/callback` بعد تخزين JWT في localStorage */
  adoptToken: (jwt: string) => void;
  setToken: (token: string | null) => void;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  register: (
    email: string,
    password: string,
    name: string,
    opts?: { referralCode?: string; startTrial?: boolean }
  ) => Promise<{ whatsappNotifyUrl?: string; needsEmailConfirmation?: boolean } | void>;
  logout: () => void;
  isApproved: boolean;
  subscriptionExpired: boolean;
  approvedModules: string[];
  /** True when the user is superadmin or matches the primary admin client identity */
  isAdmin: boolean;
  subscriptionDaysRemaining: number | null;
  subscriptionExpiryUrgent: boolean;
  /** 7 / 3 / 1 day notices for paid subs (null if N/A) */
  subscriptionExpiryNotice: "7" | "3" | "1" | null;
  /** Live countdown for trial or paid subscription end */
  subscriptionCountdown: { days: number; hours: number; minutes: number } | null;
  accountLocked: boolean;
  trialActive: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = "idara_token";
const USER_KEY = "idara_user";
const SUBSCRIPTION_KEY = "idara_subscription";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
  const [devices, setDevices] = useState<MeResponse["devices"]>([]);
  const [maxDevices, setMaxDevices] = useState(3);
  const [loading, setLoading] = useState(true);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Check localStorage on mount and immediately call refresh
  useEffect(() => {
    const stored = localStorage.getItem(TOKEN_KEY);
    const hasMagicParam = new URLSearchParams(window.location.search).has('magic');
    const isDeptRoute = window.location.pathname.startsWith('/dept/');
    
    // If this is a magic link, DO NOT restore from localStorage
    // Magic links should use their own token from URL param, not the main app session
    if (hasMagicParam && isDeptRoute) {
      setLoading(false);
      return;
    }
    
    if (stored) {
      try {
        // Accept any token for normal auth (don't validate format)
        // This ensures session persistence even if token format changes
        setToken(stored);
        
        // Always restore from localStorage first to ensure immediate availability
        const storedUser = localStorage.getItem(USER_KEY);
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
          } catch {
            localStorage.removeItem(USER_KEY);
          }
        }
        const storedSubscription = localStorage.getItem(SUBSCRIPTION_KEY);
        if (storedSubscription) {
          try {
            setSubscription(JSON.parse(storedSubscription));
          } catch {
            localStorage.removeItem(SUBSCRIPTION_KEY);
          }
        }
        
        // Set loading to false immediately so UI renders
        setLoading(false);
        
        // Call refresh in background to update data
        setTimeout(() => {
          void refresh().catch(() => {
            // If refresh fails, we still have session from localStorage
          });
        }, 0);
      } catch {
        localStorage.removeItem(TOKEN_KEY);
        setLoading(false);
      }
    } else {
      // No token found, set loading to false
      setLoading(false);
    }
    
    // Also restore user/subscription on every mount (not just when token exists)
    // This ensures session persistence even if token check fails temporarily
    const storedUser = localStorage.getItem(USER_KEY);
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch {
        localStorage.removeItem(USER_KEY);
      }
    }
    const storedSubscription = localStorage.getItem(SUBSCRIPTION_KEY);
    if (storedSubscription) {
      try {
        setSubscription(JSON.parse(storedSubscription));
      } catch {
        localStorage.removeItem(SUBSCRIPTION_KEY);
      }
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const refresh = useCallback(async () => {
    const effectiveToken = token ?? localStorage.getItem(TOKEN_KEY);
    if (!effectiveToken) {
      setUser(null);
      setSubscription(null);
      setDevices([]);
      setLoading(false);
      return;
    }

    // Check if current path is a public route (no auth required)
    const publicRoutes = ['/sign-contract/', '/auth/callback', '/login', '/register', '/', '/dept/', '/pos-agent', '/agent-pos', '/trust', '/subscription-contract'];
    const isPublicRoute = publicRoutes.some(route => window.location.pathname.startsWith(route));

    // Check if this is a magic link - don't try to refresh JWT for magic links
    const hasMagicParam = new URLSearchParams(window.location.search).has('magic');
    if (hasMagicParam) {
      setLoading(false);
      return;
    }

    // Retry logic for transient errors
    let retries = 0;
    const maxRetries = 2;

    while (retries <= maxRetries) {
      try {
        const me = await api<MeResponse>("/me", { token: effectiveToken });
        setUser(me.user);
        setSubscription(me.subscription);
        setDevices(me.devices);
        setMaxDevices(me.maxDevices);

        // Save to localStorage for persistence across refresh
        localStorage.setItem(USER_KEY, JSON.stringify(me.user));
        if (me.subscription) {
          localStorage.setItem(SUBSCRIPTION_KEY, JSON.stringify(me.subscription));
        }

        setLoading(false);
        return; // Success, exit retry loop
      } catch (e) {
        // Only clear session on 401 Unauthorized (invalid/expired token)
        // But NOT for public routes - keep session there
        if (e instanceof ApiError && e.status === 401 && !isPublicRoute) {
          console.error("[AuthContext] Token invalid, clearing session");
          setToken(null);
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(USER_KEY);
          localStorage.removeItem(SUBSCRIPTION_KEY);
          setUser(null);
          setSubscription(null);
          setLoading(false);
          return; // Exit on 401
        }

        // For network errors (no status or 5xx), retry
        if (retries < maxRetries) {
          console.error(`[AuthContext] Refresh failed (attempt ${retries + 1}/${maxRetries + 1}), retrying...`, e);
          retries++;
          await new Promise(resolve => setTimeout(resolve, 1000 * retries)); // Exponential backoff
          continue;
        }

        // Max retries reached - keep session from localStorage for network errors
        console.error("[AuthContext] Refresh failed after retries, keeping session from localStorage:", e);
        // Restore from localStorage to ensure session persists
        const storedToken = localStorage.getItem(TOKEN_KEY);
        const storedUser = localStorage.getItem(USER_KEY);
        const storedSubscription = localStorage.getItem(SUBSCRIPTION_KEY);
        
        if (storedToken) setToken(storedToken);
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
          } catch {
            localStorage.removeItem(USER_KEY);
          }
        }
        if (storedSubscription) {
          try {
            setSubscription(JSON.parse(storedSubscription));
          } catch {
            localStorage.removeItem(SUBSCRIPTION_KEY);
          }
        }
        setLoading(false);
        return;


        setLoading(false);
        return;
      }
    }
  }, [token]); // Include token in deps to ensure refresh uses latest token

  const adoptToken = useCallback((jwt: string) => {
    localStorage.setItem(TOKEN_KEY, jwt);
    setToken(jwt);
  }, []);

  // Call refresh when token changes (including initial load from localStorage)
  useEffect(() => {
    if (token) {
      void refresh();
    }
  }, [token, refresh]);

  const login = async (email: string, password: string, rememberMe?: boolean) => {
    const fp = getDeviceFingerprint();
    const deviceLabel = typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 80) : "";

    const persistSession = async (res: { token: string; user: User }) => {
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
      await refresh();
    };

    try {
      const res = await api<{ token: string; user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          rememberMe: Boolean(rememberMe),
          deviceFingerprint: fp,
          deviceLabel,
        }),
      });
      await persistSession(res);
    } catch (apiErr) {
      throw new Error(mapApiError(apiErr));
    }
  };

  const register = async (
    email: string,
    password: string,
    name: string,
    opts?: { referralCode?: string; startTrial?: boolean }
  ) => {
    const fp = getDeviceFingerprint();
    try {
      const res = await api<{ token: string; user: User; whatsappNotifyUrl?: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          name,
          referralCode: opts?.referralCode,
          ref: opts?.referralCode,
          startTrial: opts?.startTrial,
          deviceFingerprint: fp,
          deviceLabel:
            typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 80) : "",
        }),
      });
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
      await refresh();
      return { whatsappNotifyUrl: res.whatsappNotifyUrl };
    } catch (apiErr) {
      throw new Error(mapApiError(apiErr));
    }
  };

  const logout = async () => {
    try {
      // Call backend to update online status
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
    } catch (error) {
      console.error('[AuthContext] Logout API error:', error);
    }

    // Clear all local storage data
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(SUBSCRIPTION_KEY);
    localStorage.removeItem('idara_token');

    // Clear all React state
    setToken(null);
    setUser(null);
    setSubscription(null);
    setDevices([]);

    // Clear any other cached data
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('cache_') || key.startsWith('query_') || key.startsWith('supabase_')) {
        localStorage.removeItem(key);
      }
    });
  };

  const trialActive = useMemo(() => {
    const raw = user?.trial_ends_at?.trim();
    if (!raw) return false;
    const t = new Date(raw).getTime();
    return Number.isFinite(t) && t > Date.now();
  }, [user?.trial_ends_at]);

  useEffect(() => {
    setTrialWatermarkExport(Boolean(trialActive));
  }, [trialActive]);

  const isAdmin = useMemo(() => {
    return (
      Boolean(user && user.role === "superadmin") ||
      Boolean(isPrimaryAdminClient(user?.email, user?.name)) ||
      (user?.email?.toLowerCase() === PUBLIC_SUPER_ADMIN_EMAIL)
    );
  }, [user]);

  const subscriptionDaysRemaining = useMemo(() => {
    if (isAdmin) {
      return null;
    }
    if (trialActive) return null;
    const end = subscription?.ends_at?.trim();
    if (!end || subscription?.status !== "approved") return null;
    const ms = new Date(end).getTime() - Date.now();
    if (!Number.isFinite(ms)) return null;
    return Math.ceil(ms / 86400000);
  }, [isAdmin, subscription?.ends_at, subscription?.status, trialActive]);

  const subscriptionExpiryUrgent = useMemo(() => {
    if (subscriptionDaysRemaining === null) return false;
    return subscriptionDaysRemaining <= 5 && subscriptionDaysRemaining >= 0;
  }, [subscriptionDaysRemaining]);

  const subscriptionExpiryNotice = useMemo((): "7" | "3" | "1" | null => {
    if (isAdmin) return null;
    if (trialActive) return null;
    const d = subscriptionDaysRemaining;
    if (d === null || d < 0) return null;
    if (d <= 1) return "1";
    if (d <= 3) return "3";
    if (d <= 7) return "7";
    return null;
  }, [isAdmin, subscriptionDaysRemaining, trialActive]);

  const subscriptionCountdown = useMemo(() => {
    if (isAdmin) return null;
    let endIso: string | null | undefined;
    if (trialActive && user?.trial_ends_at) endIso = user.trial_ends_at;
    else if (subscription?.status === "approved" && subscription.ends_at) endIso = subscription.ends_at;
    else return null;
    const end = new Date(endIso).getTime();
    if (!Number.isFinite(end)) return null;
    let ms = end - nowTick;
    if (ms <= 0) return { days: 0, hours: 0, minutes: 0 };
    const days = Math.floor(ms / 86400000);
    ms -= days * 86400000;
    const hours = Math.floor(ms / 3600000);
    ms -= hours * 3600000;
    const minutes = Math.floor(ms / 60000);
    return { days, hours, minutes };
  }, [isAdmin, nowTick, subscription, trialActive, user?.trial_ends_at]);

  const accountLocked = Boolean(user?.account_locked);
  const subscriptionExpired = useMemo(() => {
    if (isAdmin) {
      return false;
    }
    if (trialActive) return false;
    if (!subscription || subscription.status !== "approved") return false;
    const end = subscription.ends_at?.trim();
    if (!end) return false;
    const t = new Date(end).getTime();
    if (!Number.isFinite(t)) return false;
    return t <= Date.now();
  }, [isAdmin, subscription, trialActive]);

  const isApproved = useMemo(() => {
    if (isAdmin) {
      return true;
    }
    if (trialActive) return true;
    if (!subscription || subscription.status !== "approved") return false;
    if (subscriptionExpired) return false;
    return true;
  }, [subscription, subscriptionExpired, user, trialActive]);

  const approvedModules: string[] = useMemo(() => {
    // Super Admin Override: lahcenm534@gmail.com gets all modules regardless of subscription
    if (isAdmin) {
      console.log('[AuthContext] Super Admin override - granting all modules to:', user?.email);
      return [...ALL_SAAS_MODULE_IDS];
    }
    const visaAdminOk = Boolean(user?.visa_unlock_approved);
    
    // Always include delivery_hub for all users (trial, new, subscribed)
    const alwaysInclude = ["delivery_hub", "chat"];
    
    if (trialActive) {
      const base = [...TRIAL_MODULE_IDS];
      return visaAdminOk ? [...base, "visa"] : base;
    }
    // Regular users get all modules except visa (no subscription required) + delivery_hub
    if (!isApproved || !subscription?.modules) {
      const allWithoutVisa = ALL_SAAS_MODULE_IDS.filter(m => m !== "visa");
      const base = [...new Set([...allWithoutVisa, ...alwaysInclude])];
      return visaAdminOk ? [...base, "visa"] : base;
    }
    try {
      const m = JSON.parse(subscription.modules) as string[];
      const list = Array.isArray(m) ? [...m] : [];
      const paid = subscription.status === "approved" && !subscriptionExpired;
      if (paid && !list.includes("chat")) list.push("chat");
      // Ensure delivery_hub is always included
      if (!list.includes("delivery_hub")) list.push("delivery_hub");
      return list;
    } catch {
      return visaAdminOk ? [...alwaysInclude, "visa"] : alwaysInclude;
    }
  }, [isApproved, subscription, subscriptionExpired, user, trialActive, isAdmin]);

  const value: AuthContextValue = {
    token,
    user,
    subscription,
    devices,
    maxDevices,
    loading,
    refresh,
    adoptToken,
    setToken,
    login,
    register,
    logout,
    isApproved,
    subscriptionExpired,
    approvedModules,
    isAdmin,
    subscriptionDaysRemaining,
    subscriptionExpiryUrgent,
    subscriptionExpiryNotice,
    subscriptionCountdown,
    accountLocked,
    trialActive,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
