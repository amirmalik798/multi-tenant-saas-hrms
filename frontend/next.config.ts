import type { NextConfig } from "next";

const backendOrigin = (process.env.BACKEND_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");

// Only expose explicitly trusted tunnel origins to the Next.js development server.
// Keep this unset in production; comma-separated values are supported for multiple tunnels.
const allowedDevOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  experimental: {
    // Next.js 16.4.0's CLI checker can include stale .next/dev route validators.
    // The TypeScript API checker filters development-only route types during builds.
    useTypeScriptCli: false,
  },
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/backend/:path*", destination: `${backendOrigin}/api/:path*` }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default nextConfig;
