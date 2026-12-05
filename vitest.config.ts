import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/stubs/empty.ts") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { MARGIN_LLM: "off" },
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // One shared real database cannot be wiped by several files at once.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
