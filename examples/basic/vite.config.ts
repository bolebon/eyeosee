import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// This example runs against the sources of the library, so that it can be
// used to try a change. An application imports the published package:
//   import { eyeoseeVitePlugin } from "eyeosee/bundler";
import { eyeoseeVitePlugin } from "../../src/generator/bundler";

export default defineConfig({
  plugins: [
    react(),
    eyeoseeVitePlugin({
      includes: ["src/**/*.ts", "src/**/*.tsx"],
    }),
  ],
  resolve: {
    alias: {
      eyeosee: path.resolve(__dirname, "../../src/index.ts"),
    },
  },
});
