import type { NextConfig } from "next";

// Baseline browser protections for every response
const securityHeaders = [
  // Never framed by another site (clickjacking on the admin panel)
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Photos come through the native camera via file inputs; nothing else is needed
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    // Media under /fotos/<key> is fetched from the R2 public bucket; vercel.json lets
    // Vercel's CDN cache it (see lib/media-url)
    const r2 = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
    return r2 ? [{ source: "/fotos/:key", destination: `${r2}/:key` }] : [];
  },
  async redirects() {
    // The admin panel moved to the root; keep old bookmarks and copied links working
    return [{ source: "/admin", destination: "/", permanent: false }];
  },
};

export default nextConfig;
