import { Router } from "express";
import { validate } from "../middleware/validate-request.js";
import { deviceEventSchema, devicePacketSchema, heartbeatSchema } from "../validators/reading.schema.js";
import { deviceController } from "../controllers/device.controller.js";

export function deviceRoutes(services, { deviceAuthMw, limiter }) {
  const c = deviceController(services);
  const r = Router();
  r.use(limiter, deviceAuthMw);
  r.post("/readings", validate({ body: devicePacketSchema }, { code: "INVALID_READING", status: 422, message: "The reading payload is invalid." }), c.ingest);
  r.post("/heartbeat", validate({ body: heartbeatSchema }, { status: 422 }), c.heartbeat);
  r.get("/config", c.config);
  r.post("/events", validate({ body: deviceEventSchema }, { status: 422 }), c.event);
  return r;
}
