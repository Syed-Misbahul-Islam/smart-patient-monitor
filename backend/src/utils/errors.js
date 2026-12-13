/** Application error with a stable machine-readable code. Never carries stack traces to clients. */
export class AppError extends Error {
  /**
   * @param {number} status HTTP status
   * @param {string} code stable error code, e.g. INVALID_READING
   * @param {string} message safe, human-readable message
   * @param {unknown} [details] optional safe details (e.g. validation issues)
   */
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (message = "Authentication required.") => new AppError(401, "UNAUTHENTICATED", message);
export const forbidden = (message = "You do not have permission for this action.", code = "FORBIDDEN") =>
  new AppError(403, code, message);
export const notFound = (what = "Resource") => new AppError(404, "NOT_FOUND", `${what} not found.`);
export const conflict = (code, message) => new AppError(409, code, message);
export const unprocessable = (code, message, details) => new AppError(422, code, message, details);
