import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, PlusCircle, ShieldCheck, User, UserPlus } from "lucide-react";
import wordmark from "@/assets/goodyear-wordmark.png.asset.json";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getCreatedLoginIds,
  loginWithEmail,
  PLANT_OPTIONS,
  registerAccount,
  ROLE_DESCRIPTIONS,
  type CreatedLoginId,
} from "@/lib/apiClient";
import { setRole } from "@/services/api";
import type { UserRole } from "@/types";

const ROLES: UserRole[] = ["Owner", "Plant Manager", "Supervisor", "Viewer"];

export function LoginScreen() {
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
  const [regRole, setRegRole] = useState<UserRole>("Owner");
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
      const result = await loginWithEmail(loginEmail, loginPassword);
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
      const res = await registerAccount({
        name: regName,
        email: regEmail,
        password: regPassword,
        role: regRole,
        plantCode: regRole === "Owner" ? "ALL" : regPlantCode,
        autoSignIn,
      });
      setCreatedIds(getCreatedLoginIds());

      if (autoSignIn) {
        setRole(res.role, res.plantId, regName.trim());
        return;
      }

      const createdEmail = regEmail.trim().toLowerCase();
      setSuccessMsg(`Created ${regRole} login ID: ${createdEmail}. You can create another role ID or sign in now.`);
      setLoginEmail(createdEmail);
      setLoginPassword("");
      setRegName("");
      setRegEmail("");
      setRegPassword("");

      // Advance to the next uncreated role slot automatically for convenience.
      const updatedList = getCreatedLoginIds();
      const nextUncreated = ROLES.find((r) => !updatedList.some((item) => item.role === r));
      if (nextUncreated) setRegRole(nextUncreated);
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
    setMode("create");
    setRegRole(role);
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

  return (
    <div className="min-h-screen bg-[var(--brand-navy)] text-white flex flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-5xl grid gap-6 lg:grid-cols-[1.08fr_1fr] items-stretch">
        {/* Left card: Sign In or Create Your Own Login ID */}
        <Card className="border-white/15 bg-[var(--card)] text-[var(--card-foreground)] shadow-2xl">
          <CardHeader className="space-y-4 pb-4 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-3 rounded-md bg-[var(--brand-navy)] px-4 py-2.5 w-fit">
                <img src={wordmark.url} alt="Goodyear" className="h-7 w-auto object-contain" />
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

            <div>
              <CardTitle className="text-2xl font-bold tracking-tight">
                {mode === "signin" ? "Control Room Sign In" : "Create Your Own Login ID"}
              </CardTitle>
              <CardDescription className="mt-1">
                {mode === "signin"
                  ? "Enter your own email and password to access BoilerWatch AP."
                  : "Register your own custom login ID and choose one of the 4 operational roles."}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            {mode === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-4" autoComplete="off">
                <div className="space-y-1.5">
                  <label htmlFor="bw-login-email" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                  <label htmlFor="bw-login-password" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                  <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                  </div>
                )}

                {successMsg && (
                  <div role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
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

                <p className="text-center text-xs text-muted-foreground pt-1">
                  Don't have your own login ID yet?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("create");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className="font-semibold text-foreground underline underline-offset-2"
                  >
                    Create your 4 login IDs here
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleCreateSubmit} className="space-y-3.5" autoComplete="off">
                <div className="space-y-1.5">
                  <label htmlFor="bw-reg-name" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                  <label htmlFor="bw-reg-email" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                  <label htmlFor="bw-reg-password" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                    <label htmlFor="bw-reg-role" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Role
                    </label>
                    <select
                      id="bw-reg-role"
                      value={regRole}
                      onChange={(event) => setRegRole(event.target.value as UserRole)}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                    >
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                  </div>

                  {regRole !== "Owner" && (
                    <div className="space-y-1.5">
                      <label htmlFor="bw-reg-plant" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
                  )}
                </div>

                {error && (
                  <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                  </div>
                )}

                {successMsg && (
                  <div role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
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
              </form>
            )}
          </CardContent>
        </Card>

        {/* Right card: User's own 4 Role Login IDs checklist */}
        <Card className="border-white/15 bg-white/5 text-white backdrop-blur-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2 text-[var(--brand-yellow)] text-xs font-bold uppercase tracking-wider">
              <KeyRound className="h-4 w-4" />
              Your 4 Role Login IDs
            </div>
            <CardTitle className="text-lg text-white">Create Your Own 4 Accounts</CardTitle>
            <CardDescription className="text-white/70 text-xs">
              Nothing is pre-set. Create your own login IDs for each of the 4 roles below, then sign in with the email and password you set.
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
                          Not created yet — set your own email &amp; password
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {latest ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => startCreatingForRole(role)}
                            className="border-white/25 bg-transparent text-white hover:bg-white/15 hover:text-white text-xs h-8"
                          >
                            + Add
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => selectEmailForSignIn(latest.email)}
                            className="bg-[var(--brand-yellow)] text-[var(--brand-navy)] hover:bg-[var(--brand-yellow)]/90 font-bold text-xs h-8"
                          >
                            Use Email
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => startCreatingForRole(role)}
                          className="bg-[var(--brand-yellow)] text-[var(--brand-navy)] hover:bg-[var(--brand-yellow)]/90 font-bold text-xs h-8"
                        >
                          <UserPlus className="h-3.5 w-3.5 mr-1" />
                          Create ID
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
