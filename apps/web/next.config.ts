import type { NextConfig } from "next";

const config: NextConfig = {
  // packages/core ships TypeScript source.
  transpilePackages: ["@tripwire/core"],
  turbopack: {
    // Anchor's browser build has a Node-only `require("fs")` path (ANCHOR_WALLET)
    // that never runs in the browser but still has to resolve.
    resolveAlias: { fs: { browser: "./src/lib/empty.ts" } },
  },
};

export default config;
