/**
 * Public base URL for share links (magic links, PWA /dept URLs, referral registration).
 *
 * - Set **VITE_PUBLIC_APP_URL** (no trailing slash) when the live domain must be fixed
 *   (reverse proxy, wrong Host header, or email templates built server-side).
 * - If unset, uses `window` origin plus **Vite `base`** so subpath deploys (`vite.config base`)
 *   still produce correct absolute links.
 * - On localhost / loopback, forces `http:` so `https://localhost` does not break dev certs.
 * - يصحّح تلقائياً نسخاً خاطئاً شائعاً (.com.th → .com) لدومين المشروع في المتغيّر الصريح.
 */
export function getPublicOrigin(): string {
  let explicit =
    (
      import.meta.env.VITE_PUBLIC_APP_URL ??
      import.meta.env.NEXT_PUBLIC_APP_URL ??
      import.meta.env.NEXT_PUBLIC_SITE_URL
    )?.trim() ?? "";
  if (explicit && /smartal-idara/i.test(explicit) && /\.com\.th\b/i.test(explicit)) {
    explicit = explicit.replace(/\.com\.th\b/gi, ".com");
  }
  if (explicit) return explicit.replace(/\/$/, "");

  // In development, always use localhost/window.location
  if (import.meta.env.DEV) {
    if (typeof window === "undefined") return "http://localhost:5173";
    const { protocol, hostname, host } = window.location;
    if (!host) return window.location.origin || "";
    const isLocalHost =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname.endsWith(".local");
    const proto = isLocalHost ? "http:" : protocol;
    const origin = `${proto}//${host}`;
    const base = import.meta.env.BASE_URL || "/";
    const prefix = base === "/" ? "" : base.replace(/\/$/, "");
    return `${origin}${prefix}`;
  }

  // In production, fallback to official domain
  return "https://www.smartal-idarapro.com";
}
