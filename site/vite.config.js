import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./", // the page lives under /moat/ on GitHub Pages
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2022" },
  server: { fs: { allow: [".."] } },
});
