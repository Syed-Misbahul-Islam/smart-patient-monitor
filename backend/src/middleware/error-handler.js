import { AppError } from "../utils/errors.js";
import { fail } from "../utils/respond.js";
import { logger } from "../utils/logger.js";

export function notFoundHandler(req, res) {
  fail(res, 404, "ROUTE_NOT_FOUND", `No route for ${req.method} ${req.path}.`);
}

/** Never returns stack traces, service-account data or secrets. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    if (err.status >= 500) logger.error("app_error", { req_id: req.id, code: err.code });
    return fail(res, err.status, err.code, err.message, err.details);
  }
  if (err?.type === "entity.parse.failed") return fail(res, 400, "INVALID_JSON", "The request body is not valid JSON.");
  if (err?.type === "entity.too.large") return fail(res, 413, "PAYLOAD_TOO_LARGE", "The request body is too large.");
  if (err?.message === "CORS_ORIGIN_DENIED") return fail(res, 403, "CORS_ORIGIN_DENIED", "This origin is not allowed.");
  logger.error("unhandled_error", { req_id: req.id, name: err?.name, code: err?.code, message: err?.message });
  return fail(res, 500, "INTERNAL_ERROR", "Something went wrong. The error was logged.");
}
