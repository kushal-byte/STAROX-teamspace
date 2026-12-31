import { createLogger, defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// The backend runs under `tsx watch`, so every backend save restarts it: open
// live sockets drop (ECONNRESET) and reconnects fail until it's back
// (ECONNREFUSED). The app reconnects on its own (lib/pmxLiveSync.ts,
// wireStore), so instead of a stack trace per socket, print
// one line per restart. Any other proxy error still logs in full.
const logger = createLogger();
const logError = logger.error;
const RESTART_NOISE = /(ws|http) proxy error[\s\S]*(ECONNRESET|ECONNREFUSED|EPIPE|socket hang up)/;
let lastRestartNote = 0;
logger.error = (msg, options) => {
  if (RESTART_NOISE.test(msg)) {
    if (Date.now() - lastRestartNote > 15_000) {
      lastRestartNote = Date.now();
      logger.warn("backend on :8080 is restarting — live connections will reconnect automatically", { timestamp: true });
    }
    return;
  }
  logError(msg, options);
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  customLogger: logger,
  // One .env at the top of the repo serves both apps. Only VITE_ names reach the browser.
  envDir: path.resolve(__dirname, ".."),
  server: {
    host: "::",
    port: Number(loadEnv(mode, path.resolve(__dirname, ".."), "WEB_").WEB_PORT) || 5173,
    hmr: {
      overlay: false,
    },
    // Transform the app shell and the main screens as soon as the dev server
    // starts, instead of on the first page load (a cold load used to take
    // 8-10 s while hundreds of modules compiled on demand).
    warmup: {
      clientFiles: [
        "./src/main.tsx",
        "./src/App.tsx",
        "./src/components/pmx/PmxLayout.tsx",
        "./src/components/pmx/WireLayout.tsx",
        "./src/pages/pmx/wire/ConversationView.tsx",
        "./src/components/pmx/OpsLayout.tsx",
        "./src/pages/pmx/ops/OpsToday.tsx",
      ],
    },
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:8080",
        ws: true,
        changeOrigin: true,
      },
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-ui": ["framer-motion", "lucide-react", "@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu"],
          // Charts and PDF are left to Rollup: forcing them into
          // named chunks made the entry preload ~1 MB of them on every visit
          // even though only lazy pages use them.
        },
      },
    },
  },
}));
