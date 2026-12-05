import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mammoth", "unpdf"],
  poweredByHeader: false,
  webpack(config, { isServer }) {
    if (isServer) {
      // node:sqlite is a Node built-in that webpack does not list yet.
      config.externals = [...(config.externals ?? []), { "node:sqlite": "commonjs node:sqlite" }];
    }
    return config;
  },
};
export default nextConfig;
