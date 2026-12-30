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
      name: "Main",
      includes: ["src/**/*.ts", "src/**/*.tsx"],
      excludes: ["src/admin/**"],
    }),
    // The admin area has a container of its own, so that it is only loaded
    // when it is opened.
    eyeoseeVitePlugin({
      name: "Admin",
      includes: ["src/admin/**/*.ts", "src/admin/**/*.tsx"],
      excludes: [],
      containerPath: "./src/admin/admin-container.gen.ts",
    }),
  ],
  resolve: {
    alias: {
      eyeosee: path.resolve(__dirname, "../../src/index.ts"),
    },
  },
});
