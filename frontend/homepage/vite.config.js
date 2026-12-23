import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const localPath = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  base: "/static/homepage/",
  plugins: [tailwindcss()],
  resolve: { alias: { "@": localPath("./src") } },
  esbuild: { jsx: "automatic" },
  build: {
    outDir: localPath("../../backend/static/homepage"),
    emptyOutDir: false,
    rollupOptions: {
      input: localPath("./src/homepage.jsx"),
      output: {
        banner: `/*! @license React Bits Swarm Cursor\n${readFileSync(localPath("./React-Bits-LICENSE.md"), "utf8").trim()}\n*/`,
        entryFileNames: "homepage.js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
