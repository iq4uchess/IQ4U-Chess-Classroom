import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const ROOT = path.resolve(__dirname);

const SYNTHETIC_FIREBASE = path.resolve(ROOT, "src/test/adminOfflineFirebase.js");
const SYNTHETIC_AUTHORIZATION = path.resolve(ROOT, "src/test/adminOfflineAuthorization.js");
const SYNTHETIC_AUTH = path.resolve(ROOT, "src/test/adminOfflineAuth.jsx");
const SYNTHETIC_AUTH_SERVICE = path.resolve(ROOT, "src/test/adminOfflineAuthService.js");
const SYNTHETIC_ADMIN_REALTIME = path.resolve(ROOT, "src/test/adminOfflineAdminRealtime.js");
const SYNTHETIC_USE_ANSWER_LOCK = path.resolve(ROOT, "src/test/adminOfflineUseAnswerLock.js");

const offlineAliases = [
  { find: /^(?:\.\/|(?:\.\.\/)+)services\/firebase(\.js)?$/, replacement: SYNTHETIC_FIREBASE },
  { find: /^\.\/firebase(\.js)?$/, replacement: SYNTHETIC_FIREBASE },
  { find: /^(?:\.\/|(?:\.\.\/)+)services\/authorizationClient\.js$/, replacement: SYNTHETIC_AUTHORIZATION },
  { find: /^\.\/authorizationClient\.js$/, replacement: SYNTHETIC_AUTHORIZATION },
  { find: /^(?:\.\/|\.\.\/)auth\/AuthProvider(\.jsx)?$/, replacement: SYNTHETIC_AUTH },
  { find: /^(?:\.\/|\.\.\/)auth\/authService(\.js)?$/, replacement: SYNTHETIC_AUTH_SERVICE },
  { find: /^\.\/authService(\.js)?$/, replacement: SYNTHETIC_AUTH_SERVICE },
  { find: /^\.\.\/services\/adminRealtime\.js$/, replacement: SYNTHETIC_ADMIN_REALTIME },
  { find: /^\.\.\/hooks\/useAnswerLock\.js$/, replacement: SYNTHETIC_USE_ANSWER_LOCK }
];

export default defineConfig(({ mode }) => {
  const isOffline = process.env.VITE_ADMIN_OFFLINE_PROFILING === "true"
    && (mode === "development" || process.env.VITE_ADMIN_OFFLINE_PROFILING_BUILD === "true");

  return {
    plugins: [react()],
    base: "./",
    resolve: isOffline ? { alias: offlineAliases } : undefined,
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/node_modules/firebase/") || id.includes("/node_modules/@firebase/")) {
              return "firebase-vendor";
            }
          }
        }
      }
    }
  };
});
