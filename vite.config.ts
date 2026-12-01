import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // NOTE (2026-12-01): do NOT add manualChunks here. L-3 split vendors
  // into separate chunks, but the substring rules misclassified scoped
  // packages (@floating-ui/react-dom matched "/react-dom/") and split
  // react-dom from scheduler, creating a circular vendor ⇄ vendor-react
  // import. At load, the vendor chunk's top-level lucide code read the
  // React binding before vendor-react initialized it → "Cannot read
  // properties of undefined (reading 'forwardRef')" → black page.
  // Vite's default chunking keeps node_modules together (no cycles).
}));
