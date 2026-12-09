import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Loaded by Node at runtime rather than bundled: database drivers and document parsers.
  serverExternalPackages: ["mammoth", "unpdf", "pg", "@electric-sql/pglite"],
  poweredByHeader: false,
  // Lets a second build live beside the first (for example a verification build while a test server runs).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Document uploads go through server actions; the service enforces a 4 MB file limit.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};
export default nextConfig;
