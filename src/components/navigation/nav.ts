import {
  LayoutDashboard,
  Users,
  MonitorSmartphone,
  BellRing,
  Cpu,
  BarChart3,
  UserCog,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  /** Role-specific label, e.g. "Assigned patients" for clinicians. */
  labelFor?: Partial<Record<Role, string>>;
  end?: boolean;
}

/** Role-aware navigation. This is presentation only — not access control. */
export const NAV: NavItem[] = [
  { to: "/app", label: "Overview", icon: LayoutDashboard, roles: ["admin", "doctor", "nurse"], end: true },
  {
    to: "/app/patients",
    label: "Patients",
    icon: Users,
    roles: ["admin", "doctor", "nurse"],
    labelFor: { admin: "Patient management", doctor: "Assigned patients", nurse: "Assigned patients" },
  },
  { to: "/app/monitor", label: "Live monitoring", icon: MonitorSmartphone, roles: ["nurse", "doctor", "admin"] },
  { to: "/app/alerts", label: "Alerts", icon: BellRing, roles: ["admin", "doctor", "nurse"] },
  {
    to: "/app/devices",
    label: "Devices",
    icon: Cpu,
    roles: ["admin", "nurse"],
    labelFor: { nurse: "Device & contact" },
  },
  { to: "/app/reports", label: "Reports", icon: BarChart3, roles: ["admin", "doctor"] },
  { to: "/app/users", label: "Users", icon: UserCog, roles: ["admin"] },
  { to: "/app/settings", label: "Settings", icon: Settings, roles: ["admin"] },
];

export function navFor(role: Role) {
  return NAV.filter((n) => n.roles.includes(role)).map((n) => ({ ...n, label: n.labelFor?.[role] ?? n.label }));
}
