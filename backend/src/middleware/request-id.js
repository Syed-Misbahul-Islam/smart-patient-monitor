import crypto from "node:crypto";
import { logger } from "../utils/logger.js";

/** Request IDs + one structured access-log line per request (no bodies, no patient data). */
export function requestId() {
  return (req, res, next) => {
    const incoming = req.get("x-request-id");
    req.id = incoming && /^[A-Za-z0-9_-]{6,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.set("x-request-id", req.id);
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      logger.info("http", {
        req_id: req.id,
        method: req.method,
        route: req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path,
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - start) / 1000000n),
        actor: req.user?.user_id ?? req.device?.device_id ?? null,
      });
    });
    next();
  };
}
