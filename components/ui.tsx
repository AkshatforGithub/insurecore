"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getDemoUser, SESSION_KEY, setDemoUser } from "@/lib/session";
import { ROLE_LABEL, type DemoUser, type Role } from "@/lib/types";

const TABS: Record<Role, { href: string; label: string }[]> = {
  policyholder: [{ href: "/portal", label: "My cover" }, { href: "/portal/claim", label: "File a claim" }, { href: "/messages", label: "Messages" }],
  agent: [{ href: "/agent", label: "Quote desk" }, { href: "/policies", label: "Client policies" }, { href: "/messages", label: "Messages" }],
  underwriter: [{ href: "/underwriting", label: "Referrals" }, { href: "/underwriting/rules", label: "Rate versions" }, { href: "/policies", label: "Policies" }],
  claims_officer: [{ href: "/claims", label: "My claims" }, { href: "/messages", label: "Messages" }],
  finance: [{ href: "/finance", label: "Payouts" }, { href: "/messages", label: "Messages" }],
  admin: [
    { href: "/admin", label: "Reports" }, { href: "/admin/integrity", label: "Incident checks" }, { href: "/admin/audit", label: "Audit trail" },
    { href: "/underwriting/rules", label: "Rate versions" }, { href: "/claims", label: "Claims" }, { href: "/messages", label: "Outbox" },
  ],
};

const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };
let cached: { raw: string | null; user: DemoUser | null } = { raw: null, user: null };
const snapshot = () => {
  const raw = localStorage.getItem(SESSION_KEY);
  if (raw !== cached.raw) cached = { raw, user: getDemoUser() };
  return cached.user;
};
export function useUser() {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** The desk and the open folder. Folder tabs are the navigation; the active tab joins the folder body. */
export function Shell({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const user = useUser();
  const router = useRouter();
  const path = usePathname();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const u = getDemoUser();
    if (!u || (roles && !roles.includes(u.role))) router.replace("/login");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setReady(true);
  }, [roles, router]);
  if (!ready || !user) return <p className="p-10 text-center typed text-card/80">Pulling the file…</p>;
  const tabs = TABS[user.role];
  const active = tabs.reduce<string | null>((best, t) => (path === t.href || path.startsWith(t.href + "/")) && (!best || t.href.length > best.length) ? t.href : best, null);
  return (
    <div className="min-h-screen flex flex-col">
      <header className="mx-auto w-full max-w-6xl px-4 pt-5 pb-3 flex items-center gap-4 text-card">
        <Link href={tabs[0].href} className="font-serif text-2xl font-semibold tracking-tight">InsureCore</Link>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-right leading-tight">
            <span className="block font-semibold">{user.name}</span>
            <span className="block text-card/70 text-xs">{ROLE_LABEL[user.role]}</span>
          </span>
          <button className="rounded-sm border border-card/50 px-2.5 py-1 text-xs font-semibold hover:bg-card hover:text-ink"
            onClick={() => { setDemoUser(null); router.push("/login"); }}>
            Sign out
          </button>
        </div>
      </header>
      <div className="mx-auto w-full max-w-6xl px-2 sm:px-4 pb-10 flex-1 flex flex-col">
        <nav aria-label="Sections" className="flex gap-1 overflow-x-auto pl-2 sm:pl-4">
          {tabs.map((t) => {
            const on = t.href === active;
            return (
              <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
                className={`shrink-0 rounded-t-md px-4 pt-2 pb-1.5 text-sm font-semibold whitespace-nowrap ${on ? "bg-manila text-ink" : "bg-manila-edge/80 text-ink/75 hover:bg-manila-edge"}`}>
                {t.label}
              </Link>
            );
          })}
        </nav>
        <main className="flex-1 bg-manila rounded-b-md rounded-tr-md px-3 py-5 sm:p-7 shadow-[0_18px_30px_-18px_rgba(0,0,0,0.6)]">{children}</main>
      </div>
    </div>
  );
}

/** Load-once async helper with loading / error / reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const key = JSON.stringify(deps);
  const reload = useCallback(async () => {
    setLoading(true);
    try { setData(await fnRef.current()); setError(null); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Runs an action, keeps its error, and tells the caller when it is busy. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

const TONE: Record<string, string> = {
  approved: "text-approve", settled: "text-approve", active: "text-approve", quoted: "text-approve", succeeded: "text-approve", verified: "text-approve", accepted: "text-approve", paid: "text-approve",
  rejected: "text-reject", declined: "text-reject", failed: "text-reject", expired: "text-reject", retired: "text-faded", withdrawn: "text-faded",
  referred: "text-refer", appealed: "text-refer", awaiting_cosign: "text-refer", under_review: "text-refer", upcoming: "text-refer",
  incomplete: "text-pending", pending: "text-pending", draft: "text-pending",
};
const STAMP_TEXT: Record<string, string> = { awaiting_cosign: "co-sign", under_review: "in review" };

export function Stamp({ status, fresh }: { status: string; fresh?: boolean }) {
  return <span className={`stamp ${fresh ? "stamp-new" : ""} ${TONE[status] ?? "text-ink"}`}>{STAMP_TEXT[status] ?? status.replace(/_/g, " ")}</span>;
}

export function Field({ label, children, className = "", hint }: { label: string; children: ReactNode; className?: string; hint?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-xs text-faded">{hint}</span>}
    </label>
  );
}

/** A typed line on an index card: label left, value in the typewriter face. */
export function Line({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 min-h-[1.55rem]">
      <span className="text-[13px] text-faded">{k}</span>
      <span className="typed text-sm text-right min-w-0 truncate">{v}</span>
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="border-l-4 border-reject bg-reject/8 text-reject text-sm px-3 py-2">{children}</p> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="border-2 border-dashed border-ink/25 rounded p-6 text-center text-sm text-faded">{children}</div>;
}

export function Loading() {
  return <p className="typed text-sm text-faded py-6">Pulling the file…</p>;
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-end gap-3">
      <h1 className="font-serif text-3xl font-semibold tracking-tight">{title}</h1>
      {children && <div className="text-sm text-faded max-w-xl basis-full">{children}</div>}
    </div>
  );
}

export function SectionHead({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-baseline gap-3 border-b border-ink/20 pb-1">
      <h2 className="font-serif text-xl font-semibold">{children}</h2>
      {aside && <div className="ml-auto text-sm text-faded">{aside}</div>}
    </div>
  );
}

const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "—" : `${Number(v) < 0 ? "−" : ""}$${nf.format(Math.abs(Number(v)))}`;
export const day = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
export const words = (s: string) => s.replace(/_/g, " ");
