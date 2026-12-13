import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { usePrefs } from "@/lib/store";
import { ApiError } from "@/services/api";

const LandingPage = lazy(() => import("@/pages/LandingPage"));
const LoginPage = lazy(() => import("@/pages/LoginPage"));
const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const PatientsPage = lazy(() => import("@/pages/PatientsPage"));
const PatientDetailPage = lazy(() => import("@/pages/PatientDetailPage"));
const MonitorPage = lazy(() => import("@/pages/MonitorPage"));
const AlertsPage = lazy(() => import("@/pages/AlertsPage"));
const DevicesPage = lazy(() => import("@/pages/DevicesPage"));
const ReportsPage = lazy(() => import("@/pages/ReportsPage"));
const UsersPage = lazy(() => import("@/pages/UsersPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: true,
      refetchIntervalInBackground: false,
      retry: (count, err) => !(err instanceof ApiError && (err.kind === "config" || err.status === 404)) && count < 2,
      retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
    },
  },
});

/** Frontend-only gate for the demo sign-in. Not a security boundary. */
function RequireSignIn({ children }: { children: ReactNode }) {
  const signedIn = usePrefs((p) => p.signedInAs);
  const loc = useLocation();
  if (!signedIn) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

function PageFallback() {
  return (
    <div className="grid min-h-[40vh] place-items-center" aria-busy="true">
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/app"
              element={
                <RequireSignIn>
                  <AppShell />
                </RequireSignIn>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="patients" element={<PatientsPage />} />
              <Route path="patients/:id" element={<PatientDetailPage />} />
              <Route path="monitor" element={<MonitorPage />} />
              <Route path="alerts" element={<AlertsPage />} />
              <Route path="devices" element={<DevicesPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
