import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Loader2, ArrowLeft, ShieldAlert, FlaskConical } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { BrandMark } from "@/components/layout/Brand";
import { EcgTrace } from "@/components/landing/EcgTrace";
import { setPrefs } from "@/lib/store";
import { sourceFor } from "@/services/data";
import { apiRequest } from "@/services/api";
import { pathFor } from "@/services/endpoints";
import type { Role } from "@/types";
import { cn } from "@/lib/utils";
import { ROLE_LABEL } from "@/utils/format";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address, like name@hospital.org."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  role: z.enum(["nurse", "doctor", "admin"]),
});
type Form = z.infer<typeof schema>;

function nameFromEmail(email: string) {
  const local = email.split("@")[0] ?? "user";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join(" ");
}

export default function LoginPage() {
  const [show, setShow] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const navigate = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", role: "nurse" } });
  const role = watch("role");

  useEffect(() => {
    document.title = "Sign in · Smart Patient Monitor";
  }, []);

  const onSubmit = async (v: Form) => {
    setServerError(null);
    try {
      if (sourceFor("login") === "live") {
        await apiRequest(pathFor("login"), { method: "POST", body: JSON.stringify({ email: v.email, password: v.password }) });
      } else {
        await new Promise((r) => setTimeout(r, 900)); // demo sign-in: no credentials are checked
      }
      setPrefs({ signedInAs: { name: nameFromEmail(v.email), email: v.email }, role: v.role as Role });
      navigate(loc.state?.from ?? "/app", { replace: true });
    } catch (e) {
      setServerError(e instanceof Error ? e.message : "Sign-in failed. Try again.");
    }
  };

  return (
    <div className="theme-clinic grid min-h-dvh bg-bg lg:grid-cols-[1.05fr_1fr]">
      {/* Signal panel */}
      <aside className="theme-signal relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(80%_60%_at_20%_10%,rgb(79_240_210/0.10),transparent_60%)]" />
        <Link to="/" className="relative flex items-center gap-3 text-ink-2 hover:text-ink">
          <ArrowLeft className="size-4" />
          <span className="mono-label">Project website</span>
        </Link>
        <div className="relative">
          <p className="mono-label text-accent">CH1 · Lead II · {72} bpm · illustration</p>
          <div className="relative mt-4 h-48 overflow-hidden rounded-2xl border border-line bg-surface">
            <EcgTrace bpm={72} />
          </div>
          <h1 className="wide mt-10 max-w-lg font-display text-[44px] font-extrabold leading-[0.98] tracking-[-0.03em] text-ink">
            Every heartbeat, accounted for.
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-2">
            Heart rate, SpO₂, sensor contact and fall status from the wearable, presented calmly for the people at the bedside.
          </p>
        </div>
        <p className="relative flex items-center gap-2 text-[12px] text-ink-3">
          <ShieldAlert className="size-4" /> Academic prototype — not a certified medical device.
        </p>
      </aside>

      {/* Form */}
      <main className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-[420px]">
          <Link to="/" className="mb-10 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <span className="text-[15px] font-extrabold text-ink">Smart Patient Monitor</span>
          </Link>
          <p className="mono-label text-ink-3">Smart Patient Monitor</p>
          <h2 className="mt-2 text-[30px] font-extrabold tracking-[-0.03em] text-ink">Sign in</h2>
          <p className="mt-1.5 text-[14px] text-ink-2">Monitoring dashboard for nurses, doctors and administrators.</p>

          <div className="mt-6 flex gap-3 rounded-xl border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-warn-soft px-4 py-3 text-[13px]">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-warn-ink" />
            <p className="text-ink-2">
              <span className="font-bold text-warn-ink">Demo sign-in.</span> The backend has no authentication yet, so no
              credentials are checked. Use any email and a password of 8+ characters.
            </p>
          </div>

          <form className="mt-6 space-y-5" noValidate onSubmit={handleSubmit(onSubmit)}>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="name@hospital.org"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "email-err" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="email-err" className="text-[12px] font-semibold text-crit-ink">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  className="pr-11"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? "pw-err" : undefined}
                  {...register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
                  aria-label={show ? "Hide password" : "Show password"}
                  aria-pressed={show}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password && (
                <p id="pw-err" className="text-[12px] font-semibold text-crit-ink">
                  {errors.password.message}
                </p>
              )}
            </div>

            <fieldset>
              <legend className="text-[13px] font-semibold text-ink">Preview the interface as</legend>
              <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup">
                {(["nurse", "doctor", "admin"] as Role[]).map((r) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={role === r}
                    key={r}
                    onClick={() => setValue("role", r)}
                    className={cn(
                      "h-10 rounded-[10px] border text-[13px] font-semibold transition-colors",
                      role === r
                        ? "border-accent-strong bg-accent-soft text-accent-strong"
                        : "border-line-strong bg-surface text-ink-2 hover:bg-surface-2",
                    )}
                  >
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-ink-3">Changes navigation only. Real access control needs server-side authorisation.</p>
            </fieldset>

            {serverError && (
              <p role="alert" className="rounded-lg bg-crit-soft px-3 py-2 text-[13px] font-semibold text-crit-ink">
                {serverError}
              </p>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="animate-spin" /> Signing in…
                </>
              ) : (
                "Sign in"
              )}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
