import { Router } from "express";
import { ok } from "../utils/respond.js";

export function healthRoutes({ store }) {
  const r = Router();
  // Existing tested route: API health check.
  // Returns JSON for API clients and test runners.
  // Falls through to static index.html when a browser navigates to "/".
  r.get("/", (req, res, next) => {
    const isBrowserDoc = req.get("sec-fetch-dest") === "document" || req.get("sec-fetch-mode") === "navigate";
    if (isBrowserDoc) {
      return next();
    }
    return ok(res, { status: "ok", service: "smart-patient-monitor-api", time: new Date().toISOString() });
  });

  r.get("/api/health", (_req, res) =>
    ok(res, { status: "ok", service: "smart-patient-monitor-api", time: new Date().toISOString() }),
  );
  // Deeper check including the data store.
  r.get("/api/v1/health", async (_req, res) => {
    let storeOk = false;
    try {
      storeOk = await store.ping();
    } catch {
      storeOk = false;
    }
    res.status(storeOk ? 200 : 503).json({
      success: storeOk,
      data: { status: storeOk ? "ok" : "degraded", data_store: store.kind, store_reachable: storeOk, time: new Date().toISOString() },
    });
  });
  return r;
}
