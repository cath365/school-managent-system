import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "nodemailer"],
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"], "/app/bus/**": ["./data/**/*"] },
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  async headers() {
    return [...["/app/:path*", "/platform/:path*", "/auth/:path*", "/momo/:path*", "/tracker", "/email/:path*", "/visit"].map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex" }] })), { // not for search engines
      source: "/sw.js",
      headers: [{ key: "Content-Type", value: "application/javascript; charset=utf-8" }, { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
    }, {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    }];
  },
};

export default config;
