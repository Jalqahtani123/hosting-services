import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  esbuild: { jsx: "automatic" }, // lets tests render .tsx components with react-dom/server
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // server modules guard against client bundling; tests run on the server anyway
      "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
