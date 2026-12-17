import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Quality bar, security: CSP and hardening headers on every response. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  // Social sign-in (Google, LinkedIn, X) and Stripe checkout redirect a form post off-site; Chrome
  // checks form-action on those redirects, so every provider's authorize host must be listed here.
  "form-action 'self' https://accounts.google.com https://www.linkedin.com https://x.com https://twitter.com https://checkout.stripe.com https://billing.stripe.com",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["postgres", "sharp"],
  // Profile photos are uploaded through a server action: up to 4 MB images plus form overhead.
  // Room for a 4 MB photo (MAX_UPLOAD_BYTES in lib/photo.ts) plus the form fields.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  transpilePackages: ["@samepath/core", "@samepath/ui"],
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default config;
