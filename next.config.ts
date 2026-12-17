import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // yahoo-finance2 is a server-only Node library; load it from node_modules at
  // runtime instead of bundling it.
  serverExternalPackages: ["yahoo-finance2", "@libsql/client", "libsql"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
