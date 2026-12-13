import { Router } from "express";
import { requireRole } from "../middleware/authenticate.js";
import { validate } from "../middleware/validate-request.js";
import {
  alertRulesSchema,
  deviceAssignmentSchema,
  deviceCreateSchema,
  notificationTokenSchema,
  reportQuerySchema,
  userCreateSchema,
  userPatchSchema,
} from "../validators/staff.schemas.js";
import { adminController } from "../controllers/admin.controller.js";

/** Devices, users, dashboard, notifications, reports and configuration under /api/v1. */
export function staffAdminRoutes(services) {
  const c = adminController(services);
  const r = Router();
  const admin = requireRole("admin");

  r.get("/devices", c.listDevices);
  r.get("/devices/:id", c.getDevice);
  r.get("/devices/:id/status", c.getDeviceStatus);
  r.get("/devices/:id/waveform", c.getDeviceWaveform);
  r.post("/devices", admin, validate({ body: deviceCreateSchema }), c.registerDevice);
  r.patch("/devices/:id/assignment", admin, validate({ body: deviceAssignmentSchema }), c.assignDevice);
  r.post("/devices/:id/credentials", admin, c.rotateDeviceCredential);
  r.delete("/devices/:id/credentials", admin, c.revokeDeviceCredential);

  r.get("/users/me", c.me);
  r.post("/users/me/notification-tokens", validate({ body: notificationTokenSchema }), c.addNotificationToken);
  r.get("/users", admin, c.listUsers);
  r.post("/users", admin, validate({ body: userCreateSchema }), c.createUser);
  r.patch("/users/:id", admin, validate({ body: userPatchSchema }), c.updateUser);

  r.get("/dashboard/summary", c.dashboard);

  r.get("/notifications", c.inbox);
  r.post("/notifications/:id/read", c.markRead);

  r.get("/reports", requireRole("admin", "doctor"), validate({ query: reportQuerySchema }), c.report);

  r.get("/config/alert-rules", c.getAlertRules);
  r.put("/config/alert-rules", admin, validate({ body: alertRulesSchema }), c.putAlertRules);
  r.get("/config/system", admin, c.getSystemInfo);
  r.get("/config/data-source", c.getDataSource);
  r.patch("/config/data-source", admin, c.patchDataSource);
  return r;
}
