import { defineConfig } from "vitest/config";

export default defineConfig({
  // Vite 8 resolve os paths do tsconfig nativamente (aliases "@/...").
  resolve: {
    tsconfigPaths: true,
    // "server-only" é um marcador do Next; em testes Node é no-op.
    alias: { "server-only": new URL("./tests/server-only-stub.ts", import.meta.url).pathname },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    clearMocks: true,
  },
});
