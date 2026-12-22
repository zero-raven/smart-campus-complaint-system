import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const localPath = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  base: "/static/auth-effects/",
  plugins: [tailwindcss()],
  resolve: { alias: { "@": localPath("./src") } },
  esbuild: { jsx: "automatic" },
  build: {
    outDir: localPath("../../backend/static/auth-effects"),
    emptyOutDir: false,
    rollupOptions: {
      input: localPath("./auth/auth-effects.jsx"),
      output: {
        entryFileNames: "auth-effects.js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
