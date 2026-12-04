import type { NextConfig } from "next";

// Next's App Router inlines bootstrap scripts without nonces, so scripts allow
// 'unsafe-inline'; everything else is locked down. connect-src stays open to
// any https/wss host because the RPC URL is configurable and web3.js confirms
// transactions over a websocket to it.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "media-src 'self'",
  "connect-src 'self' https: wss:",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  // packages/core ships TypeScript source.
  transpilePackages: ["@tripwire/core"],
  turbopack: {
    // Anchor's browser build has a Node-only `require("fs")` path (ANCHOR_WALLET)
    // that never runs in the browser but still has to resolve.
    resolveAlias: { fs: { browser: "./src/lib/empty.ts" } },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;
