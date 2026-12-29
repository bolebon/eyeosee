import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "happy-dom",
    setupFiles: ["./tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Type tests: assertions on types, checked by the TypeScript compiler.
    typecheck: {
      enabled: true,
      tsconfig: "./tsconfig.json",
      include: ["src/**/*.test-d.ts"],
    },
    coverage: {
      include: ["src/**/*"],
      exclude: ["src/__tests__/**/*", "src/generator/cli.ts"],
    },
  },
});
