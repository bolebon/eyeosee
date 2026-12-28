/// <reference types="vitest/config" />
import { copyFileSync } from "fs";
import { resolve } from "path";
import dts from "vite-plugin-dts";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    dts({
      rollupTypes: true,
      // The ESM entry needs its own declaration file: a `.d.ts` next to a
      // `.mjs` is read as CommonJS types by TypeScript's node16 resolution.
      afterBuild: () => {
        copyFileSync(
          resolve(__dirname, "dist/eyeosee.d.ts"),
          resolve(__dirname, "dist/eyeosee.d.mts")
        );
      },
    }),
  ],
  test: {
    globals: true,
    environment: "happy-dom",
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      include: ["src/**/*"],
      exclude: [
        "src/__tests__/**/*",
        "src/generator/cli.ts",
        "src/generator/bundler.ts",
        "src/generator/defaults.const.ts",
      ],
    },
  },
  build: {
    lib: {
      // Could also be a dictionary or array of multiple entry points
      entry: {
        main: resolve(__dirname, "src/index.ts"),
      },
      name: "EyeOSee",
      // the proper extensions will be added
      fileName: "eyeosee",
      formats: ["es", "cjs", "umd", "iife"],
    },
    rollupOptions: {
      // make sure to externalize deps that shouldn't be bundled
      // into your library
      external: ["react"],
      output: {
        // Provide global variables to use in the UMD build
        // for externalized deps
        globals: {
          react: "React",
        },
      },
    },
  },
});
