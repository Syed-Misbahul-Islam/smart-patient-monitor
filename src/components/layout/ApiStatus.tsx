import { NavLink } from "react-router-dom";
import { useHealth, useNow } from "@/hooks/queries";
import { apiBaseUrl, ApiError } from "@/services/api";
import { usePrefs } from "@/lib/store";
import { fmtAgo } from "@/utils/format";
import { Tooltip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** Header indicator for the one implemented read route: GET / (health check). */
export function ApiStatus() {
  usePrefs((p) => p.apiBaseOverride); // re-render when the URL changes
  const base = apiBaseUrl();
  const health = useHealth();
  const now = useNow(5000);

  let label = "API checking";
  let tone = "text-ink-3";
  let dot = "bg-offline";
  let detail = `GET ${base || "(not set)"}/`;

  if (!base || (health.error instanceof ApiError && health.error.kind === "config")) {
    label = "API not set";
    detail = "Set VITE_API_BASE_URL or a URL in Settings to run the health check.";
  } else if (health.status === "success") {
    label = "API online";
    tone = "text-ok";
    dot = "bg-ok";
    detail = `GET ${base}/ responded ${fmtAgo(health.dataUpdatedAt, now)}. Checked every 30 s (polling).`;
  } else if (health.isError) {
    label = "API unreachable";
    tone = "text-crit-ink";
    dot = "bg-crit";
    detail = `${(health.error as Error).message} Last attempt ${fmtAgo(health.errorUpdatedAt, now)}.`;
  }

  return (
    <Tooltip content={detail}>
      <NavLink
        to="/app/settings#api"
        className={cn(
          "hidden h-8 items-center gap-2 rounded-full border border-line bg-surface px-3 text-[12px] font-bold sm:inline-flex",
          tone,
        )}
      >
        <span className={cn("block size-2 rounded-full", dot, label === "API online" && "live-dot")} />
        {label}
      </NavLink>
    </Tooltip>
  );
}
