import { loadConfig } from "./config/environment.js";
import { createStore } from "./repositories/index.js";
import { createApp } from "./app.js";
import { createLogProvider, createFcmProvider } from "./services/notification.service.js";
import { createWebSocketService } from "./services/websocket.service.js";
import { logger } from "./utils/logger.js";
import { seedDemo } from "./utils/demo-seed.js";

const config = loadConfig();
const store = await createStore(config);

let verifyIdToken = async () => {
  throw new Error("Firebase Auth is not configured.");
};
let notificationProvider = createLogProvider();
if (config.authMode === "firebase" || config.notificationProvider === "fcm") {
  const fb = await import("./config/firebase.js");
  if (config.authMode === "firebase") verifyIdToken = (t) => fb.firebaseAuth(config).verifyIdToken(t, true);
  if (config.notificationProvider === "fcm") notificationProvider = createFcmProvider({ messaging: fb.firebaseMessaging(config), store });
}

const websocketService = createWebSocketService({ store });
const { app, services } = createApp({ config, store, notificationProvider, verifyIdToken, websocketService });

// Local trial without Firebase: the memory store starts with SYNTHETIC demo data (not in production).
if (store.kind === "memory" && !config.isProd && process.env.SEED_DEMO !== "false") {
  const seeded = await seedDemo({ store, services, config });
  logger.warn("server.demo_seeded", { users: seeded.users, note: "Synthetic data. Staff auth: 'Authorization: Bearer dev:<user_id>'." });
  if (seeded.deviceAuthorization) process.stdout.write(`\nDemo device credential:\n  Authorization: ${seeded.deviceAuthorization}\n\n`);
}

const server = app.listen(config.port, "0.0.0.0", () => {
  logger.info("server.started", {
    port: config.port,
    env: config.env,
    data_store: store.kind,
    auth_mode: config.authMode,
    notification_provider: notificationProvider.name,
    websocket: `ws://0.0.0.0:${config.port}/ws`,
  });
  if (store.kind === "memory") logger.warn("server.memory_store", { note: "Data is in memory and is lost on restart." });
  if (config.allowLegacyUnauthenticated) logger.warn("server.legacy_route_open", { route: "POST /api/readings" });
});

websocketService.attachToServer(server);

// Device silence → offline state + alert, evaluated on the server even when no browser is open.
const sweeper = setInterval(() => {
  services.devices.sweepOffline().catch((e) => logger.error("sweeper.failed", { message: e.message }));
}, config.offlineSweepIntervalMs);
sweeper.unref();

async function shutdown(signal) {
  logger.info("server.stopping", { signal });
  clearInterval(sweeper);
  websocketService.close();
  server.close();
  await services.notifications.drain();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
