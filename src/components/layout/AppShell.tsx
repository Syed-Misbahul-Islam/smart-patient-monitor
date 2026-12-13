import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BellRing,
  ChevronsLeft,
  ChevronsRight,
  FlaskConical,
  LogOut,
  Menu,
  Search,
  SlidersHorizontal,
  ShieldAlert,
  ExternalLink,
} from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { setPrefs, usePrefs } from "@/lib/store";
import { navFor } from "@/components/navigation/nav";
import { BrandLockup } from "./Brand";
import { Button, Tooltip, TooltipProvider } from "@/components/ui/primitives";
import {
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
  SheetContent,
} from "@/components/ui/overlay";
import { useAlerts } from "@/hooks/queries";
import { ApiStatus } from "./ApiStatus";
import { ErrorBoundary } from "./ErrorBoundary";
import { initials, ROLE_LABEL } from "@/utils/format";
import type { Role } from "@/types";

function SideNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const role = usePrefs((p) => p.role);
  const alerts = useAlerts();
  const activeCount = alerts.data?.filter((a) => a.status === "active").length ?? 0;
  const items = navFor(role);

  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-3">
      {items.map((item) => {
        const Icon = item.icon;
        const link = (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14px] font-semibold text-ink-2 transition-colors",
                "hover:bg-surface-2 hover:text-ink",
                isActive && "bg-accent-soft text-accent-strong hover:bg-accent-soft hover:text-accent-strong",
                collapsed && "justify-center px-0",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                )}
                <Icon className="size-[18px] shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{item.label}</span>}
                {item.to === "/app/alerts" && activeCount > 0 && (
                  <span
                    className={cn(
                      "ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-crit-ink px-1.5 text-[11px] font-bold text-white tabular",
                      collapsed && "absolute right-1.5 top-1 ml-0 h-4 min-w-4 px-1 text-[10px]",
                    )}
                    aria-label={`${activeCount} active alerts`}
                  >
                    {activeCount}
                  </span>
                )}
              </>
            )}
          </NavLink>
        );
        return collapsed ? (
          <Tooltip key={item.to} content={item.label} side="right">
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function PrototypeNote({ collapsed }: { collapsed: boolean }) {
  if (collapsed)
    return (
      <Tooltip content="Academic prototype, not a certified medical device." side="right">
        <span className="mx-auto grid size-10 place-items-center rounded-[10px] text-ink-3">
          <ShieldAlert className="size-[18px]" />
        </span>
      </Tooltip>
    );
  return (
    <div className="mx-3 rounded-xl border border-line bg-surface-2 p-3">
      <p className="flex items-center gap-2 text-[12px] font-bold text-ink">
        <ShieldAlert className="size-4 text-ink-3" /> Academic prototype
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
        Not a certified medical device. It does not diagnose or replace clinical judgement.
      </p>
    </div>
  );
}

function UserMenu() {
  const { role, signedInAs } = usePrefs();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <button
          className="flex h-10 items-center gap-2.5 rounded-[10px] pl-1 pr-2 hover:bg-surface-2"
          aria-label="Account menu"
        >
          <span className="grid size-8 place-items-center rounded-full bg-navy text-[12px] font-bold text-white">
            {initials(signedInAs?.name)}
          </span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block max-w-36 truncate text-[13px] font-bold text-ink">{signedInAs?.name ?? "Guest"}</span>
            <span className="block text-[11px] font-medium text-ink-3">{ROLE_LABEL[role]} view</span>
          </span>
        </button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>Preview the interface as</DropdownLabel>
        <DropdownRadioGroup value={role} onValueChange={(v) => setPrefs({ role: v as Role })}>
          {(["nurse", "doctor", "admin"] as Role[]).map((r) => (
            <DropdownRadioItem key={r} value={r}>
              {ROLE_LABEL[r]}
            </DropdownRadioItem>
          ))}
        </DropdownRadioGroup>
        <p className="px-2.5 pb-2 pt-1 text-[11px] leading-snug text-ink-3">
          Role switching only changes the layout. It is not access control.
        </p>
        <DropdownSeparator />
        <DropdownItem onSelect={() => navigate("/app/settings")}>
          <SlidersHorizontal /> Preferences & API
        </DropdownItem>
        <DropdownItem onSelect={() => navigate("/")}>
          <ExternalLink /> Project website
        </DropdownItem>
        <DropdownSeparator />
        <DropdownItem
          onSelect={() => {
            setPrefs({ signedInAs: null });
            navigate("/login");
          }}
        >
          <LogOut /> Sign out
        </DropdownItem>
      </DropdownContent>
    </DropdownMenu>
  );
}

function DemoModeBadge() {
  return (
    <Tooltip content="Patient, alert and device data are synthetic. Only GET / and POST /api/readings exist on the backend today.">
      <NavLink
        to="/app/settings#data-source"
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--warn)_35%,transparent)] bg-warn-soft px-3 text-[12px] font-bold text-warn-ink"
      >
        <FlaskConical className="size-3.5" />
        <span>Demo mode</span>
      </NavLink>
    </Tooltip>
  );
}

function AlertBell() {
  const alerts = useAlerts();
  const active = alerts.data?.filter((a) => a.status === "active") ?? [];
  const critical = active.some((a) => a.severity === "critical");
  return (
    <Tooltip content={`${active.length} active alert${active.length === 1 ? "" : "s"}`}>
      <NavLink
        to="/app/alerts"
        className="relative grid size-10 place-items-center rounded-[10px] text-ink-2 hover:bg-surface-2 hover:text-ink"
        aria-label={`Alerts: ${active.length} active`}
      >
        <BellRing className="size-[18px]" />
        {active.length > 0 && (
          <span
            className={cn(
              "absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white tabular",
              critical ? "bg-crit-ink" : "bg-warn-ink",
            )}
          >
            {active.length}
          </span>
        )}
      </NavLink>
    </Tooltip>
  );
}

function GlobalSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className="relative hidden w-full max-w-sm md:block"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`/app/patients${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <label htmlFor="global-search" className="sr-only">
        Search patients by name or ID
      </label>
      <input
        id="global-search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search patients by name or ID"
        className="h-10 w-full rounded-[10px] border border-line bg-surface-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-3 focus-visible:border-accent-2 focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[color-mix(in_oklab,var(--accent-2)_18%,transparent)]"
      />
    </form>
  );
}

export function AppShell() {
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const reduce = useReducedMotion();

  useEffect(() => {
    document.documentElement.classList.remove("theme-signal");
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <TooltipProvider>
      <div className="theme-clinic min-h-dvh bg-bg font-sans text-ink">
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to content
        </a>

        {/* Desktop sidebar */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-surface transition-[width] duration-300 ease-[var(--ease-out)] lg:flex",
            collapsed ? "w-[76px]" : "w-[264px]",
          )}
        >
          <div className={cn("flex h-16 items-center px-5", collapsed && "justify-center px-0")}>
            <NavLink to="/app" aria-label="Smart Patient Monitor overview">
              <BrandLockup collapsed={collapsed} />
            </NavLink>
          </div>
          <div className="scrollbar-thin flex-1 overflow-y-auto py-4">
            <SideNav collapsed={collapsed} />
          </div>
          <div className="space-y-3 pb-4">
            <PrototypeNote collapsed={collapsed} />
            <div className={cn("px-3", collapsed && "flex justify-center")}>
              <button
                onClick={() => setPrefs({ sidebarCollapsed: !collapsed })}
                className={cn(
                  "flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-semibold text-ink-3 hover:bg-surface-2 hover:text-ink",
                  collapsed && "w-10 justify-center px-0",
                )}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
              >
                {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
                {!collapsed && "Collapse"}
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile / tablet drawer */}
        <DialogPrimitive.Root open={drawer} onOpenChange={setDrawer}>
          <SheetContent label="Navigation">
            <div className="flex h-16 items-center px-5">
              <BrandLockup />
            </div>
            <div className="flex-1 overflow-y-auto py-4">
              <SideNav collapsed={false} onNavigate={() => setDrawer(false)} />
            </div>
            <div className="pb-5">
              <PrototypeNote collapsed={false} />
            </div>
          </SheetContent>
        </DialogPrimitive.Root>

        <div className={cn("transition-[padding] duration-300 ease-[var(--ease-out)]", collapsed ? "lg:pl-[76px]" : "lg:pl-[264px]")}>
          <header className="sticky top-0 z-20 border-b border-line bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] backdrop-blur-xl">
            <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation"
                onClick={() => setDrawer(true)}
              >
                <Menu className="size-5" />
              </Button>
              <GlobalSearch />
              <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
                <Tooltip content="Return to project landing page with 3D heart & fluid blood flow">
                  <NavLink
                    to="/"
                    className="hidden h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink-2 hover:bg-surface-2 hover:text-ink sm:inline-flex"
                  >
                    <ExternalLink className="size-3.5" /> Landing page
                  </NavLink>
                </Tooltip>
                <ApiStatus />
                <DemoModeBadge />
                <AlertBell />
                <UserMenu />
              </div>
            </div>
          </header>

          <main id="main" className="mx-auto max-w-[1440px] px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <ErrorBoundary>
                  <Outlet />
                </ErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mono-label mb-2 text-ink-3">{eyebrow}</p>}
        <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-ink sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14px] text-ink-2">{description}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
