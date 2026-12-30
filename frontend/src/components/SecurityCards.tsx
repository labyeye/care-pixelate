import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, KeyRound, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { passkeysSupported, serializeAttestation, toCreationOptions } from "@/lib/webauthn";
import { authAPI, tenantAPI } from "@/services/api";

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const timeAgo = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 6) return "Active now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "Yesterday" : `${d} days ago`;
};

function Shell({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

/** Icon + two lines of text + an optional remove button. */
function Line({ icon, title, sub, onRemove, removeLabel }: { icon: ReactNode; title: ReactNode; sub: string; onRemove?: () => void; removeLabel?: string }) {
  return (
    <div className="flex items-center gap-3 border-2 border-black px-3 py-2">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{title}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={removeLabel} title={removeLabel} className="p-1">
          <Trash2 className="h-4 w-4 text-red-600" />
        </button>
      )}
    </div>
  );
}

export function PasskeysCard() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ["passkeys"], queryFn: authAPI.passkeys });
  const [password, setPassword] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["passkeys"] });

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const o = await authAPI.passkeyRegisterOptions(password);
      const cred = (await navigator.credentials.create({ publicKey: toCreationOptions(o) })) as PublicKeyCredential | null;
      if (!cred) return;
      await authAPI.passkeyRegister({
        challengeToken: o.challengeToken,
        ...serializeAttestation(cred),
      });
      toast.success("Passkey added");
      setAsking(false);
      setPassword("");
      refresh();
    } catch (err) {
      if ((err as Error)?.name !== "NotAllowedError") toast.error(errText(err)); // NotAllowed = the person cancelled
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Remove this passkey? You won't be able to sign in with it.")) return;
    try {
      await authAPI.passkeyDelete(id);
      refresh();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <Shell title="Passkey" description="Sign in with your fingerprint, face or screen lock. No password, no code.">
      {isLoading ? (
        <ContentSkeleton rows={2} />
      ) : (
        data.map((p) => (
          <Line
            key={p._id}
            icon={<KeyRound className="h-4 w-4 shrink-0 text-[#FA731C]" />}
            title={p.name}
            sub={`Added ${day(p.createdAt)}${p.lastUsedAt ? ` · Last used ${day(p.lastUsedAt)}` : ""}`}
            onRemove={() => remove(p._id)}
            removeLabel="Remove passkey"
          />
        ))
      )}
      {!passkeysSupported() ? (
        <p className="text-sm text-muted-foreground">This browser doesn't support passkeys.</p>
      ) : asking ? (
        <form onSubmit={add} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pk-pass">Your password</Label>
            <Input id="pk-pass" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !password}>Continue</Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => setAsking(true)}>Add a passkey</Button>
      )}
    </Shell>
  );
}

export function DevicesCard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { data = [], isLoading } = useQuery({ queryKey: ["sessions"], queryFn: authAPI.sessions });

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Sign out ${name}?`)) return;
    try {
      await authAPI.removeSession(id);
      toast.success("Device signed out");
      qc.invalidateQueries({ queryKey: ["sessions"] });
    } catch (err) {
      toast.error(errText(err));
    }
  };
  const everywhere = async () => {
    if (!window.confirm("Sign out of every device, including this one?")) return;
    try {
      await authAPI.logoutAll();
      await logout().catch(() => {}); // the cookie is already dead; this clears the app state
      navigate("/login");
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <Shell title="Signed-in devices" description="Where your account is open. Sign out anything you don't recognise.">
      {isLoading ? (
        <ContentSkeleton rows={2} />
      ) : data.length ? (
        data.map((d) => (
          <Line
            key={d._id}
            icon={d.platform === "web" ? <Globe className="h-4 w-4 shrink-0 text-[#024BAB]" /> : <Smartphone className="h-4 w-4 shrink-0 text-[#024BAB]" />}
            title={
              <>
                {d.deviceName}
                {d.current && <span className="ml-2 text-xs text-[#00885F]">This device</span>}
              </>
            }
            sub={[timeAgo(d.lastActiveAt), d.ip].filter(Boolean).join(" · ")}
            onRemove={d.current ? undefined : () => remove(d._id, d.deviceName)}
            removeLabel={`Sign out ${d.deviceName}`}
          />
        ))
      ) : (
        <p className="text-sm text-muted-foreground">Devices appear here the next time you sign in.</p>
      )}
      <Button variant="outline" onClick={everywhere}>Sign out everywhere</Button>
    </Shell>
  );
}

export function PasswordCard() {
  const qc = useQueryClient();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const mismatch = !!again && next !== again;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await authAPI.changePassword(cur, next);
      toast.success("Password changed. Your other devices were signed out.");
      setCur("");
      setNext("");
      setAgain("");
      qc.invalidateQueries({ queryKey: ["sessions"] });
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (id: string, label: string, value: string, set: (v: string) => void, auto: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="password" autoComplete={auto} value={value} onChange={(e) => set(e.target.value)} />
    </div>
  );

  return (
    <Shell title="Password" description="At least 8 characters with uppercase, lowercase and a number.">
      <form onSubmit={save} className="space-y-3">
        {field("pw-cur", "Current password", cur, setCur, "current-password")}
        {field("pw-new", "New password", next, setNext, "new-password")}
        {field("pw-again", "Repeat new password", again, setAgain, "new-password")}
        {mismatch && <p className="text-xs font-bold text-red-600">The two passwords don't match.</p>}
        <Button type="submit" disabled={busy || !cur || next.length < 8 || next !== again}>Change password</Button>
      </form>
    </Shell>
  );
}

/** Owner only: doctors and admins must have an authenticator app before they can use NestDoc. */
export function MfaPolicyCard() {
  const { user, tenant, refreshSession } = useAuth();
  const [busy, setBusy] = useState(false);
  if (user?.role !== "tenant_owner") return null;
  const on = !!tenant?.security?.requireMfa;

  const toggle = async () => {
    if (!on && !user.totpEnabled) return void toast.error("Turn on your own authenticator app first, or you would lock yourself out.");
    if (!on && !window.confirm("Doctors and admins without an authenticator app will have to set one up before they can continue. Turn this on?")) return;
    setBusy(true);
    try {
      await tenantAPI.setRequireMfa(!on);
      await refreshSession();
      toast.success(on ? "Two-factor is optional now" : "Two-factor is now required for doctors and admins");
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Require two-factor sign-in" description="For every doctor and admin of your organisation.">
      <Button variant={on ? "outline" : "default"} disabled={busy} onClick={toggle}>
        {on ? "Make it optional" : "Require it"}
      </Button>
    </Shell>
  );
}
