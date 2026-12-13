import { randomId } from "../utils/ids.js";
import { logger } from "../utils/logger.js";

/** Audit log for sensitive actions. Stores identifiers and actions, not clinical content. */
export function createActivityService({ store }) {
  return {
    async log(entry) {
      const doc = { log_id: randomId("log"), at: new Date().toISOString(), ...entry };
      try {
        await store.activity.log(doc);
      } catch (e) {
        // Audit failures must never break the request, but they must be visible.
        logger.error("activity.log_failed", { action: entry.action, error: e.message });
      }
    },
  };
}
