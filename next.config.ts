import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Socket.IO and Prisma run on the custom Node server (server.ts); keep them out of the bundle.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg", "socket.io", "pdfkit", "nodemailer", "exceljs", "unzipper"],
  poweredByHeader: false,
  // Security headers on every page and API response.
  async headers() {
    const prod = process.env.NODE_ENV === "production";
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" }, // no clickjacking: the site can't be shown inside other sites
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(self)" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            // Scripts, styles, fonts and connections only from this site (blocks injected scripts from elsewhere).
            // Images may come from map tile servers (https). 'unsafe-inline' scripts are needed by Next.js itself;
            // React escapes everything people type, so inline injection is covered there (see e2e-security).
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              `connect-src 'self' ws: wss:${prod ? "" : " http://localhost:* ws://localhost:*"}`,
              "media-src 'self' blob:",
              "worker-src 'self' blob:",
              "frame-src 'none'",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
            ].join("; "),
          },
          { key: "Cross-Origin-Resource-Policy", value: "same-site" },
          ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
        ],
      },
    ];
  },
};

export default nextConfig;
