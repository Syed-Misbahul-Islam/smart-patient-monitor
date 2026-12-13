import express from "express";
import helmet from "helmet";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { requestId } from "./middleware/request-id.js";
import { staffAuth } from "./middleware/authenticate.js";
import { deviceAuth } from "./middleware/device-auth.js";
import { deviceLimiter, staffLimiter } from "./middleware/rate-limit.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { createActivityService } from "./services/activity.service.js";
import { createAccessService } from "./services/access.service.js";
import { createAlertEngine } from "./services/alert-engine.service.js";
import { createAlertWorkflowService } from "./services/alert-workflow.service.js";
import { createDeviceService } from "./services/device.service.js";
import { createNotificationService, createLogProvider } from "./services/notification.service.js";
import { createPatientService } from "./services/patient.service.js";
import { createReadingService } from "./services/reading.service.js";
import { healthRoutes } from "./routes/health.routes.js";
import { readingRoutes } from "./routes/reading.routes.js";
import { deviceRoutes } from "./routes/device.routes.js";
import { patientRoutes } from "./routes/patient.routes.js";
import { alertRoutes } from "./routes/alert.routes.js";
import { staffAdminRoutes } from "./routes/staff-admin.routes.js";
import { vitalsRoutes } from "./routes/vitals.routes.js";

/**
 * Build the Express app. Dependencies are injected so tests can use the in-memory store and a fake
 * notification provider; production wiring lives in server.js.
 */
export function createApp({ config, store, notificationProvider, verifyIdToken, notificationRetry, websocketService = null }) {
  const activity = createActivityService({ store });
  const notifications = createNotificationService({
    store,
    provider: notificationProvider ?? createLogProvider(),
    appBaseUrl: config.appBaseUrl,
    activity,
    retry: notificationRetry,
  });
  const alertEngine = createAlertEngine({ store, notifications, activity, websocketService });
  const access = createAccessService({ store });
  const services = {
    config,
    store,
    activity,
    notifications,
    alertEngine,
    access,
    websocketService,
    devices: createDeviceService({ store, alertEngine, activity, config }),
    readings: createReadingService({ store, alertEngine, activity, config, websocketService }),
    patients: createPatientService({ store, config }),
    workflow: createAlertWorkflowService({ store, access, activity, websocketService }),
  };

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const clientDist = path.resolve(__dirname, "../../dist");

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestId());
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        // Devices and server-to-server calls send no Origin header.
        if (
          !origin ||
          config.corsOrigins.includes(origin) ||
          origin === "http://localhost:3000" ||
          origin === "http://127.0.0.1:3000"
        ) {
          return cb(null, true);
        }
        cb(new Error("CORS_ORIGIN_DENIED"));
      },
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-API-Key", "X-Device-Key", "X-Device-Id"],
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    }),
  );
  app.use(express.json({ limit: config.jsonBodyLimit }));
  app.use((req, res, next) => {
    // Bound request time; a stuck Firestore call must not hold a socket forever.
    res.setTimeout(15_000, () => {
      if (!res.headersSent) res.status(503).json({ success: false, error: { code: "TIMEOUT", message: "The request timed out." } });
    });
    next();
  });

  const deviceAuthMw = deviceAuth({ devices: services.devices, config });
  const staffAuthMw = staffAuth({ config, store, verifyIdToken });
  const staffLimit = staffLimiter(config.rateLimitStaffPerMin);

  app.use(healthRoutes(services));
  app.use(vitalsRoutes(services));
  app.use(readingRoutes({ ...services, deviceAuthMw }));

  // Auth login route
  app.post("/api/auth/login", (req, res) => {
    const role = req.body?.role ?? "nurse";
    const userId = role === "admin" ? "demo_admin" : role === "doctor" ? "demo_doctor" : "demo_nurse";
    return res.status(200).json({ success: true, data: { token: `dev:${userId}`, user: { user_id: userId, role } } });
  });

  app.use("/api/v1/device", deviceRoutes(services, { deviceAuthMw, limiter: deviceLimiter(config.rateLimitDevicePerMin) }));
  app.use("/api/v1/patients", staffLimit, staffAuthMw, patientRoutes(services));
  app.use("/api/v1/alerts", staffLimit, staffAuthMw, alertRoutes(services));
  app.use("/api/v1", staffLimit, staffAuthMw, staffAdminRoutes(services));

  // Mount unversioned /api routes matching frontend endpoints and specification
  app.use("/api/patients", staffLimit, staffAuthMw, patientRoutes(services));
  app.use("/api/alerts", staffLimit, staffAuthMw, alertRoutes(services));
  app.use("/api", staffLimit, staffAuthMw, staffAdminRoutes(services));

  // Serve production build of frontend on the same port
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api") || req.path.startsWith("/readings")) {
        return next();
      }
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, services };
}
