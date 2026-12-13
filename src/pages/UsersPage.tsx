import { useMemo, useState } from "react";
import { UserPlus, Pencil, UserX, Search, Lock, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, Input, NativeSelect, Skeleton, Tooltip } from "@/components/ui/primitives";
import { EmptyState, ErrorState, InlineNotice, Pill, SourceBadge } from "@/components/status/Status";
import { useNow, usePatients, useUsers } from "@/hooks/queries";
import { fmtAgo, initials, ROLE_LABEL } from "@/utils/format";
import type { Role } from "@/types";

const NEEDS = "Needs secure user-management endpoints and server-side authorisation. Not available yet.";

function Locked({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip content={NEEDS}>
      <span tabIndex={0} className="inline-flex">
        {children}
      </span>
    </Tooltip>
  );
}

export default function UsersPage() {
  const users = useUsers();
  const patients = usePatients();
  const now = useNow(10_000);
  const [q, setQ] = useState("");
  const [role, setRole] = useState<"all" | Role>("all");
  const pMap = useMemo(() => new Map(patients.data?.map((p) => [p.patient_id, p])), [patients.data]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (users.data ?? []).filter((u) => (role === "all" || u.role === role) && (!s || u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s)));
  }, [users.data, q, role]);

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Users & roles"
        description="Staff accounts, roles and patient assignments."
        meta={<SourceBadge source="demo" />}
        actions={
          <Locked>
            <Button variant="primary" disabled>
              <UserPlus /> Invite user
            </Button>
          </Locked>
        }
      />
      <InlineNotice className="mb-5" tone="neutral" icon={<Lock />} title="Layout preview">
        Creating, editing and deactivating users stays disabled until the backend has authentication, role-based
        authorisation and audited endpoints. Hiding menu items in the browser is not access control.
      </InlineNotice>

      <Card>
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_200px] sm:p-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <label htmlFor="us-q" className="sr-only">Search users</label>
            <Input id="us-q" className="pl-9" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div>
            <label htmlFor="us-role" className="sr-only">Role</label>
            <NativeSelect id="us-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
              <option value="all">All roles</option>
              <option value="admin">Administrators</option>
              <option value="doctor">Doctors</option>
              <option value="nurse">Nurses</option>
            </NativeSelect>
          </div>
        </div>
        <div className="border-t border-line">
          {users.isPending ? (
            <div className="space-y-2 p-5">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : users.isError ? (
            <ErrorState error={users.error} onRetry={() => users.refetch()} />
          ) : list.length === 0 ? (
            <EmptyState icon={<Users />} title="No users match" />
          ) : (
            <ul className="divide-y divide-line">
              {list.map((u) => (
                <li key={u.user_id} className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-[13px] font-bold text-ink-2">{initials(u.name)}</span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-bold text-ink">
                        {u.name}
                        <Pill tone={u.role === "admin" ? "info" : u.role === "doctor" ? "accent" : "neutral"}>{ROLE_LABEL[u.role]}</Pill>
                        {u.status === "deactivated" && <Pill tone="offline">Deactivated</Pill>}
                      </p>
                      <p className="truncate text-[12px] text-ink-3">
                        {u.email}
                        {u.ward && ` · ${u.ward}`} · active {fmtAgo(u.last_active, now)}
                      </p>
                    </div>
                  </div>
                  <div className="min-w-0 md:w-[38%]">
                    <p className="text-[11px] font-semibold text-ink-3">Assigned patients</p>
                    <p className="truncate text-[13px] text-ink-2">
                      {u.assigned_patients.length ? u.assigned_patients.map((id) => pMap.get(id)?.name ?? id).join(", ") : u.role === "admin" ? "All (administrator)" : "None"}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Locked>
                      <Button size="icon-sm" variant="ghost" disabled aria-label={`Edit ${u.name}`}>
                        <Pencil />
                      </Button>
                    </Locked>
                    <Locked>
                      <Button size="icon-sm" variant="ghost" disabled aria-label={`Deactivate ${u.name}`}>
                        <UserX />
                      </Button>
                    </Locked>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </>
  );
}
