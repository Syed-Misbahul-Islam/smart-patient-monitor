import { Router } from "express";
import { requireRole } from "../middleware/authenticate.js";
import { validate } from "../middleware/validate-request.js";
import { patientCreateSchema, patientPatchSchema, readingsQuerySchema } from "../validators/staff.schemas.js";
import { patientController } from "../controllers/patient.controller.js";

export function patientRoutes(services) {
  const c = patientController(services);
  const r = Router();
  r.get("/", c.list);
  r.post("/", requireRole("admin"), validate({ body: patientCreateSchema }), c.create);
  r.get("/:id", c.get);
  r.patch("/:id", requireRole("admin"), validate({ body: patientPatchSchema }), c.update);
  r.put("/:id", requireRole("admin"), validate({ body: patientPatchSchema }), c.update);
  r.get("/:id/latest", c.latest);
  r.get("/:id/readings/latest", c.latest);
  r.get("/:id/live/latest", c.liveLatest);
  r.get("/:id/live/history", c.liveHistory);
  r.get("/:id/readings", validate({ query: readingsQuerySchema }), c.readings);
  r.get("/:id/alerts", c.alerts);
  r.get("/:id/summary", c.summary);
  r.get("/:id/waveform", c.waveform);
  return r;
}
