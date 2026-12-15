import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// VITE_BASE is set to /trueroll-orbit/ by the GitHub Pages workflow.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
});
