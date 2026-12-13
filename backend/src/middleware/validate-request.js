import { AppError } from "../utils/errors.js";

/** Validate body / query / params with zod. Parsed values replace the raw ones (req.valid.*). */
export function validate({ body, query, params }, { code = "INVALID_REQUEST", status = 400, message = "The request is invalid." } = {}) {
  return (req, _res, next) => {
    req.valid = req.valid ?? {};
    for (const [key, schema] of [
      ["body", body],
      ["query", query],
      ["params", params],
    ]) {
      if (!schema) continue;
      const r = schema.safeParse(req[key] ?? {});
      if (!r.success) {
        const details = r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message }));
        throw new AppError(status, code, message, details);
      }
      req.valid[key] = r.data;
    }
    next();
  };
}
