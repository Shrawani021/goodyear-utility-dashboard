import { useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  PlusCircle,
  ShieldCheck,
  User,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getCreatedLoginIds,
  loginWithEmail,
  PLANT_OPTIONS,
  registerAccount,
  ROLE_DESCRIPTIONS,
  startDemoSession,
  type CreatedLoginId,
} from "@/lib/apiClient";
import { setRole } from "@/services/api";
import type { UserRole } from "@/types";

const ROLES: UserRole[] = ["Owner", "Plant Manager", "Supervisor", "Viewer"];

interface LoginScreenProps {
  backendRequired?: boolean;
  demoOnly?: boolean;
  variant?: "boilerwatch" | "utility";
}

export function LoginScreen({
  backendRequired = false,
  demoOnly = false,
  variant = "boilerwatch",
}: LoginScreenProps) {
  const isUtility = variant === "utility";
  const [mode, setMode] = useState<"signin" | "create">("signin");

  // Sign-in fields start completely empty — no pre-filled credentials.
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Create-your-own Login ID fields
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [showRegPw, setShowRegPw] = useState(false);
  const regRole: UserRole = "Viewer";
  const [regPlantCode, setRegPlantCode] = useState("AUR");

  const [createdIds, setCreatedIds] = useState<CreatedLoginId[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    setCreatedIds(getCreatedLoginIds());
  }, []);

  const handleSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccessMsg("");
    setSubmitting(true);
    try {
      const result = await loginWithEmail(loginEmail, loginPassword, {
        requireBackend: backendRequired,
      });
      setRole(result.role, result.plantId, result.name);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  const submitCreateAccount = async (autoSignIn: boolean) => {
    setError("");
    setSuccessMsg("");
    setSubmitting(true);
    try {
      const res = await registerAccount(
        {
          name: regName,
          email: regEmail,
          password: regPassword,
          role: regRole,
          plantCode: regPlantCode,
          autoSignIn,
        },
        { requireBackend: backendRequired },
      );
      setCreatedIds(getCreatedLoginIds());

      if (autoSignIn) {
        setRole(res.role, res.plantId, regName.trim());
        return;
      }

      const createdEmail = regEmail.trim().toLowerCase();
      setSuccessMsg(`Created ${regRole} login ID: ${createdEmail}. You can sign in now.`);
      setLoginEmail(createdEmail);
      setLoginPassword("");
      setRegName("");
      setRegEmail("");
      setRegPassword("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to create login ID.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitCreateAccount(false);
  };

  const startCreatingForRole = (role: UserRole) => {
    if (role !== "Viewer") {
      setError("Only Viewer accounts can self-register. Ask an Owner to create elevated accounts.");
      return;
    }
    setMode("create");
    setError("");
    setSuccessMsg("");
  };

  const selectEmailForSignIn = (email: string) => {
    setMode("signin");
    setLoginEmail(email);
    setLoginPassword("");
    setError("");
    setSuccessMsg("");
  };

  const enterDemo = () => {
    startDemoSession();
    setRole("Owner", undefined, "AP Demo Owner");
  };

  return (
    <div
      className={
        isUtility
          ? "min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-center px-4 py-10"
          : "min-h-screen bg-[var(--brand-navy)] text-white flex flex-col justify-center px-4 py-10"
      }
    >
      {isUtility && (
        <div className="mx-auto mb-7 w-full max-w-lg text-center">
          <div className="text-2xl font-black tracking-tight text-[var(--brand-navy)]">
            GOODYEAR
          </div>
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.18em] text-slate-500">
            Asia Pacific · Utility Operations
          </p>
        </div>
      )}
      <div
        className={`mx-auto w-full ${
          isUtility ? "max-w-lg" : "max-w-5xl grid gap-6 lg:grid-cols-[1.08fr_1fr] items-stretch"
        }`}
      >
        {/* Left card: Sign In or Create Your Own Login ID */}
        <Card
          className={
            isUtility
              ? "border-slate-200 bg-white text-slate-900 shadow-xl"
              : "border-white/15 bg-[var(--card)] text-[var(--card-foreground)] shadow-2xl"
          }
        >
          <CardHeader className="space-y-4 pb-4 border-b border-[var(--border)]">
            {isUtility ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-amber-100 text-[var(--brand-navy)]">
                    <Activity className="h-6 w-6" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
                    Daily Performance Control
                  </span>
                </div>
                {!demoOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode(mode === "signin" ? "create" : "signin");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className="text-sm font-semibold text-[var(--brand-navy)] underline underline-offset-2"
                  >
                    {mode === "signin" ? "Create account" : "Back to sign in"}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-3 rounded-md bg-[var(--brand-navy)] px-4 py-2.5 w-fit">
                  <span className="text-sm font-black tracking-tight text-white">GOODYEAR</span>
                  <span className="text-xs font-extrabold tracking-widest text-[var(--brand-yellow)]">
                    BOILERWATCH AP
                  </span>
                </div>

                <div className="inline-flex rounded-md border border-[var(--border)] p-0.5 bg-muted">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                      mode === "signin"
                        ? "bg-[var(--brand-navy)] text-white"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("create");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                      mode === "create"
                        ? "bg-[var(--brand-navy)] text-white"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Create Login ID
                  </button>
                </div>
              </div>
            )}

            <div>
              <CardTitle className="text-2xl font-bold tracking-tight">
                {demoOnly
                  ? "Public demo access"
                  : isUtility && mode === "signin"
                    ? "Welcome back"
                    : mode === "signin"
                      ? "Control Room Sign In"
                      : "Create Your Own Login ID"}
              </CardTitle>
              <CardDescription className="mt-1">
                {demoOnly
                  ? "Live account sign-in is unavailable on this public preview. Open the read-only sample dashboard below."
                  : isUtility && mode === "signin"
                    ? "Sign in to review utility performance across Asia Pacific."
                    : mode === "signin"
                      ? "Enter your own email and password to access BoilerWatch AP."
                      : "Create a Viewer login ID. An Owner creates accounts for elevated roles."}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            {demoOnly ? (
              <div className="space-y-3">
                <Button
                  type="button"
                  className="w-full bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]/90 font-semibold"
                  onClick={enterDemo}
                >
                  Explore sample dashboard
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  No account or backend needed. Demo data is read-only and not operational.
                </p>
              </div>
            ) : mode === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-4" autoComplete="off">
                <div className="space-y-1.5">
                  <label
                    htmlFor="bw-login-email"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Email (Login ID)
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="bw-login-email"
                      type="email"
                      autoComplete="off"
                      required
                      value={loginEmail}
                      onChange={(event) => setLoginEmail(event.target.value)}
                      placeholder="Enter your email"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bw-login-password"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="bw-login-password"
                      type={showLoginPw ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={loginPassword}
                      onChange={(event) => setLoginPassword(event.target.value)}
                      placeholder="Enter your password"
                      className="pl-9 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((prev) => !prev)}
                      aria-label={showLoginPw ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showLoginPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                  >
                    {error}
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                  >
                    {successMsg}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]/90 font-semibold"
                >
                  <ShieldCheck className="h-4 w-4 mr-2 text-[var(--brand-yellow)]" />
                  {submitting ? "Signing in..." : "Sign in"}
                </Button>

                {isUtility && (
                  <div className="space-y-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full font-semibold"
                      onClick={enterDemo}
                    >
                      Explore sample dashboard
                    </Button>
                    <p className="text-center text-xs text-muted-foreground">
                      No account or backend needed. Demo data is read-only and not operational.
                    </p>
                  </div>
                )}

                <p className="text-center text-xs text-muted-foreground pt-1">
                  {isUtility ? "Need access? " : "Don't have your own login ID yet? "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("create");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className="font-semibold text-foreground underline underline-offset-2"
                  >
                    {isUtility ? "Create a Viewer login ID" : "Create a Viewer login ID here"}
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleCreateSubmit} className="space-y-3.5" autoComplete="off">
                <div className="space-y-1.5">
                  <label
                    htmlFor="bw-reg-name"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="bw-reg-name"
                      type="text"
                      required
                      minLength={2}
                      value={regName}
                      onChange={(event) => setRegName(event.target.value)}
                      placeholder="e.g. Shrawani"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bw-reg-email"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Your Email (Login ID)
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="bw-reg-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(event) => setRegEmail(event.target.value)}
                      placeholder="you@example.com"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bw-reg-password"
                    className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Create Password (min 6 characters)
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="bw-reg-password"
                      type={showRegPw ? "text" : "password"}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(event) => setRegPassword(event.target.value)}
                      placeholder="Choose your password"
                      className="pl-9 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPw((prev) => !prev)}
                      aria-label={showRegPw ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showRegPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bw-reg-role"
                      className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Role
                    </label>
                    <select
                      id="bw-reg-role"
                      value="Viewer"
                      disabled
                      className="flex h-9 w-full rounded-md border border-input bg-muted px-3 py-1 text-sm shadow-xs"
                    >
                      <option>Viewer — self-registration</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="bw-reg-plant"
                      className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Assigned Plant
                    </label>
                    <select
                      id="bw-reg-plant"
                      value={regPlantCode}
                      onChange={(event) => setRegPlantCode(event.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                    >
                      {PLANT_OPTIONS.map((plant) => (
                        <option key={plant.code} value={plant.code}>
                          {plant.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {isUtility && (
                  <p className="text-xs text-muted-foreground">
                    Self-registration creates Viewer accounts only. Owner access requires an
                    existing Owner account.
                  </p>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                  >
                    {error}
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                  >
                    {successMsg}
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2 pt-1">
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={submitting}
                    className="w-full font-semibold"
                  >
                    <PlusCircle className="h-4 w-4 mr-1.5" />
                    {submitting ? "Saving..." : "Create & Add Another"}
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCreateAccount(true)}
                    className="w-full bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]/90 font-semibold"
                  >
                    <UserPlus className="h-4 w-4 mr-1.5 text-[var(--brand-yellow)]" />
                    {submitting ? "Creating..." : "Create & Sign In"}
                  </Button>
                </div>
                {isUtility && (
                  <p className="text-center text-xs text-muted-foreground">
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signin");
                        setError("");
                        setSuccessMsg("");
                      }}
                      className="font-semibold text-foreground underline underline-offset-2"
                    >
                      Sign in
                    </button>
                  </p>
                )}
              </form>
            )}
          </CardContent>
        </Card>

        {/* Right card: User's own 4 Role Login IDs checklist */}
        {!isUtility && (
          <Card className="border-white/15 bg-white/5 text-white backdrop-blur-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-[var(--brand-yellow)] text-xs font-bold uppercase tracking-wider">
                <KeyRound className="h-4 w-4" />
                Your 4 Role Login IDs
              </div>
              <CardTitle className="text-lg text-white">Role-based access</CardTitle>
              <CardDescription className="text-white/70 text-xs">
                Create a Viewer account here. An Owner assigns elevated roles and plant access.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3">
              {ROLES.map((role, index) => {
                const createdForRole = createdIds.filter((item) => item.role === role);
                const latest = createdForRole.at(-1);
                return (
                  <div
                    key={role}
                    className="rounded-lg border border-white/15 bg-white/5 p-3.5 transition-colors hover:bg-white/10"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--brand-yellow)] text-[11px] font-extrabold text-[var(--brand-navy)]">
                            {index + 1}
                          </span>
                          <span className="font-bold text-sm text-white">{role}</span>
                          {latest && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> Created
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-white/70">{ROLE_DESCRIPTIONS[role]}</p>
                        {latest ? (
                          <p className="mt-1 font-mono text-xs text-[var(--brand-yellow)]">
                            {latest.name} ({latest.email})
                          </p>
                        ) : (
                          <p className="mt-1 text-xs italic text-white/50">
                            {role === "Viewer"
                              ? "Not created yet — set your own email & password"
                              : "Created by an Owner from User management"}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {latest && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => selectEmailForSignIn(latest.email)}
                            className="bg-[var(--brand-yellow)] text-[var(--brand-navy)] hover:bg-[var(--brand-yellow)]/90 font-bold text-xs h-8"
                          >
                            Use Email
                          </Button>
                        )}
                        {role === "Viewer" ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => startCreatingForRole(role)}
                            className="bg-[var(--brand-yellow)] text-[var(--brand-navy)] hover:bg-[var(--brand-yellow)]/90 font-bold text-xs h-8"
                          >
                            <UserPlus className="h-3.5 w-3.5 mr-1" />
                            {latest ? "+ Add" : "Create ID"}
                          </Button>
                        ) : (
                          <span className="text-xs text-white/60">Owner-managed</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
