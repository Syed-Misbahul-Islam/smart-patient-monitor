import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { data } from "@/services/data";
import { usePrefs } from "@/lib/store";
import type { MonitoringAlert, TimeRange } from "@/types";

/**
 * Controlled polling. TanStack Query never overlaps requests for the same key, retries with backoff,
 * and pauses while the tab is hidden. This is polling, not a push stream, and the UI says so.
 */
function usePoll() {
  return usePrefs((p) => p.pollSec) * 1000;
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: data.health,
    refetchInterval: 30_000,
    retry: 1,
  });
}

export function usePatients() {
  const poll = usePoll();
  return useQuery({ queryKey: ["patients"], queryFn: data.patients, refetchInterval: poll });
}

export function usePatient(id: string) {
  const poll = usePoll();
  return useQuery({ queryKey: ["patient", id], queryFn: () => data.patient(id), refetchInterval: poll });
}

export function useHistory(id: string, range: TimeRange) {
  const poll = usePoll();
  return useQuery({
    queryKey: ["history", id, range],
    queryFn: () => data.history(id, range),
    refetchInterval: range === "1h" ? poll : range === "6h" ? poll * 4 : 5 * 60_000,
    placeholderData: (prev) => (prev && prev.range === range ? prev : undefined),
  });
}

export function useAlerts() {
  const poll = usePoll();
  return useQuery({ queryKey: ["alerts"], queryFn: data.alerts, refetchInterval: poll });
}

export function useDevices() {
  const poll = usePoll();
  return useQuery({ queryKey: ["devices"], queryFn: data.devices, refetchInterval: poll });
}

export function useUsers() {
  return useQuery({ queryKey: ["users"], queryFn: data.users });
}

export function useReport(from: number, to: number) {
  return useQuery({ queryKey: ["report", from, to], queryFn: () => data.report(from, to), staleTime: 60_000 });
}

export function useLiveWaveform(patientId: string | null | undefined, enabled: boolean = true) {
  return useQuery({
    queryKey: ["liveWaveform", patientId],
    queryFn: () => (patientId ? data.liveWaveform(patientId) : null),
    enabled: Boolean(patientId) && enabled,
    refetchInterval: 800,
    staleTime: 500,
    retry: 1,
  });
}

export function useLiveLatest(patientId: string | null | undefined, enabled: boolean = true) {
  return useQuery({
    queryKey: ["liveLatest", patientId],
    queryFn: () => (patientId ? data.liveLatest(patientId) : null),
    enabled: Boolean(patientId) && enabled,
    refetchInterval: 1000,
    staleTime: 800,
    retry: 1,
  });
}

export function useAlertAction() {
  const qc = useQueryClient();
  const signedIn = usePrefs((p) => p.signedInAs);
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "acknowledge" | "resolve" }) =>
      action === "acknowledge" ? data.acknowledgeAlert(id, signedIn?.name ?? "Demo user") : data.resolveAlert(id),
    onSuccess: (updated: MonitoringAlert) => {
      qc.setQueryData<MonitoringAlert[]>(["alerts"], (old) =>
        old?.map((a) => (a.alert_id === updated.alert_id ? updated : a)),
      );
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
  });
}

/** Re-renders every `ms` so relative times ("12 s ago") and freshness stay honest between polls. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
