import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { outDir: "web", emptyOutDir: true, rolldownOptions: { input: ["index.html", "arranque.html"] } },
  server: { proxy: { "/api": "http://localhost:7860" } },
});
