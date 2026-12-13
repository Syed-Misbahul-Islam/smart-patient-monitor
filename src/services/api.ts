import { ENV_API_BASE_URL } from "./config";
import { getPrefs } from "@/lib/store";

export class ApiError extends Error {
  status: number | null;
  kind: "network" | "timeout" | "http" | "config";
  constructor(message: string, kind: ApiError["kind"], status: number | null = null) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

/** Base URL: a per-browser override from Settings wins over the build-time VITE_API_BASE_URL.
 * When running on the same port (full-stack), defaults to window.location.origin.
 */
export function apiBaseUrl(): string {
  const o = getPrefs().apiBaseOverride?.trim().replace(/\/+$/, "");
  if (o) return o;
  if (ENV_API_BASE_URL) return ENV_API_BASE_URL;
  if (typeof window !== "undefined" && window.location?.origin) return window.location.origin;
  return "http://localhost:3000";
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const base = apiBaseUrl();
  if (!base) throw new ApiError("API base URL is not configured.", "config");

  const { timeoutMs = 10_000, ...init } = options;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (init.signal) init.signal.addEventListener("abort", () => ctrl.abort(), { once: true });

  let response: Response;
  const prefs = getPrefs();
  const userRole = prefs?.role ?? "nurse";
  const devUid = userRole === "admin" ? "demo_admin" : userRole === "doctor" ? "demo_doctor" : "demo_nurse";
  const incomingHeaders = (init.headers as Record<string, string>) || {};
  const authHeader = incomingHeaders["Authorization"] || incomingHeaders["authorization"] || `Bearer dev:${devUid}`;

  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
        ...incomingHeaders,
      },
    });
  } catch (e) {
    if (ctrl.signal.aborted) throw new ApiError(`Request timed out after ${timeoutMs / 1000}s.`, "timeout");
    throw new ApiError("Could not reach the API. Check the URL, CORS and that the server is running.", "network");
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text; // e.g. GET / may return plain text
  }

  if (!response.ok) {
    const body = data as { message?: unknown; error?: { message?: string } } | null;
    const msg =
      body && typeof body === "object"
        ? (typeof body.message === "string" ? body.message : body.error?.message || `Request failed: ${response.status}`)
        : `Request failed: ${response.status}`;
    throw new ApiError(msg, "http", response.status);
  }

  if (
    data &&
    typeof data === "object" &&
    "success" in (data as Record<string, unknown>) &&
    "data" in (data as Record<string, unknown>)
  ) {
    return (data as { data: T }).data;
  }
  return data as T;
}
