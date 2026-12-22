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
      input: {
        "auth-effects": localPath("./auth/auth-effects.jsx"),
        "route-transitions": localPath("./auth/route-transitions.js"),
      },
      output: {
        entryFileNames: "[name].js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
