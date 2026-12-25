import { createServer } from "vite";

process.env.VITE_ADMIN_OFFLINE_PROFILING = "true";
process.env.VITE_ADMIN_PERF_METRICS = "true";

const server = await createServer({
  configFile: "vite.config.js",
  mode: "development",
  server: { host: "127.0.0.1", port: 5191, strictPort: true }
});

await server.listen();
server.printUrls();

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.close();
}

process.once("SIGINT", () => close().finally(() => process.exit(0)));
process.once("SIGTERM", () => close().finally(() => process.exit(0)));
