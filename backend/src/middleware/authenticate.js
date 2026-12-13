import { forbidden, unauthorized } from "../utils/errors.js";

/**
 * Staff authentication.
 *  - AUTH_MODE=firebase: verifies a Firebase ID token ("Authorization: Bearer <idToken>") and loads
 *    users/{uid}. The role comes from the server-side user document, never from the client.
 *  - AUTH_MODE=dev (refused in production): "Authorization: Bearer dev:<user_id>" for local testing.
 */
export function staffAuth({ config, store, verifyIdToken }) {
  return async (req, _res, next) => {
    const header = req.get("authorization") ?? "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) throw unauthorized();

    let uid;
    if (config.authMode === "dev") {
      if (!token.startsWith("dev:")) throw unauthorized("Use 'Bearer dev:<user_id>' in development auth mode.");
      uid = token.slice(4);
    } else {
      try {
        uid = (await verifyIdToken(token)).uid;
      } catch {
        throw unauthorized("Invalid or expired token.");
      }
    }
    const user = await store.users.get(uid);
    if (!user) throw forbidden("No staff account exists for this identity.", "USER_NOT_REGISTERED");
    if (!user.active) throw forbidden("This account is deactivated.", "USER_INACTIVE");
    req.user = user;
    next();
  };
}

/** Role gate. Patient-level access is checked separately in the access service. */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw forbidden("Your role does not allow this action.", "ROLE_FORBIDDEN");
    next();
  };
}
