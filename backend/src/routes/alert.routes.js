import { Router } from "express";
import { validate } from "../middleware/validate-request.js";
import { alertEscalateSchema, alertResolveSchema, alertsQuerySchema } from "../validators/staff.schemas.js";
import { alertController } from "../controllers/alert.controller.js";

export function alertRoutes(services) {
  const c = alertController(services);
  const r = Router();
  r.get("/", validate({ query: alertsQuerySchema }), c.list);
  r.get("/:id", c.get);
  r.post("/:id/acknowledge", c.acknowledge);
  r.patch("/:id/acknowledge", c.acknowledge);
  r.post("/:id/resolve", validate({ body: alertResolveSchema }), c.resolve);
  r.patch("/:id/resolve", validate({ body: alertResolveSchema }), c.resolve);
  r.post("/:id/escalate", validate({ body: alertEscalateSchema }), c.escalate);
  r.patch("/:id/escalate", validate({ body: alertEscalateSchema }), c.escalate);
  return r;
}
