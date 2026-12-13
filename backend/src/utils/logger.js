/**
 * Structured JSON-lines logger. Do not pass patient details or raw sensor payloads; log identifiers,
 * codes and counts only.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const min = LEVELS[process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "error" : "info")] ?? 20;

function write(level, msg, fields) {
  if (LEVELS[level] < min) return;
  const line = { t: new Date().toISOString(), level, msg, ...fields };
  (level === "error" ? process.stderr : process.stdout).write(JSON.stringify(line) + "\n");
}

export const logger = {
  debug: (msg, fields) => write("debug", msg, fields),
  info: (msg, fields) => write("info", msg, fields),
  warn: (msg, fields) => write("warn", msg, fields),
  error: (msg, fields) => write("error", msg, fields),
};
