import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { fail } from "../utils/respond.js";

const handler = (req, res) => fail(res, 429, "RATE_LIMITED", "Too many requests. Slow down and retry later.");

/** Per-device limit (falls back to IP before authentication). */
export const deviceLimiter = (perMin) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMin,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => {
      const m = /^Device ([^:]+):/.exec(req.get("authorization") ?? "");
      return m ? `dev:${m[1]}` : `ip:${ipKeyGenerator(req.ip ?? "")}`;
    },
    handler,
  });

export const staffLimiter = (perMin) =>
  rateLimit({ windowMs: 60_000, limit: perMin, standardHeaders: "draft-8", legacyHeaders: false, handler });
