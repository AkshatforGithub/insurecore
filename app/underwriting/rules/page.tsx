"use client";
import { useState } from "react";
import { get, post } from "@/lib/api";
import { day, ErrorNote, Field, Loading, PageHead, SectionHead, Shell, Stamp, useAction, useAsync, useUser, words } from "@/components/ui";

type Rule = {
  id: string; product_code: string; version: number; factors: Record<string, unknown>; status: string; note: string;
  proposed_by: string; proposed_by_name: string; approved_by_name: string | null; created_at: string; activated_at: string | null;
};
const EDITABLE = ["base_rate", "min_premium", "tax_rate", "max_sum_insured", "refer_score"] as const;

export default function Rules() {
  return <Shell roles={["underwriter", "admin"]}><Body /></Shell>;
}

const show = (v: unknown) => (typeof v === "object" ? JSON.stringify(v) : String(v));

function Body() {
  const user = useUser()!;
  const rules = useAsync(() => get<Rule[]>("/api/rules"), []);
  if (rules.loading && !rules.data) return <Loading />;
  if (rules.error) return <ErrorNote>{rules.error}</ErrorNote>;
  const products = [...new Set(rules.data!.map((r) => r.product_code))];
  return (
    <>
      <PageHead title="Rate versions">
        Premiums come from versioned rating rules. A new version is proposed by an administrator and goes live only after someone else approves it. Policies keep the version they were sold on.
      </PageHead>
      {user.role === "admin" && <Propose rules={rules.data!} onDone={rules.reload} />}
      {products.map((p) => {
        const list = rules.data!.filter((r) => r.product_code === p);
        const active = list.find((r) => r.status === "active");
        return (
          <section key={p}>
            <SectionHead>{p[0].toUpperCase() + p.slice(1)}</SectionHead>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {list.map((r) => <RuleCard key={r.id} r={r} active={active} onDone={rules.reload} />)}
            </div>
          </section>
        );
      })}
    </>
  );
}

function RuleCard({ r, active, onDone }: { r: Rule; active?: Rule; onDone: () => void }) {
  const user = useUser()!;
  const act = useAction();
  const changed = active && r.id !== active.id ? Object.keys(r.factors).filter((k) => show(r.factors[k]) !== show(active.factors[k])) : [];
  const review = (decision: "approve" | "reject") => act.run(async () => { await post(`/api/rules/${r.id}`, { decision }); onDone(); });
  return (
    <div className="index-card px-4 pt-2 pb-4">
      <div className="flex items-baseline justify-between h-[1.85rem]"><span className="typed font-bold">{r.product_code} v{r.version}</span><Stamp status={r.status} /></div>
      <p className="mt-2 leading-[1.55rem] text-sm">{r.note}</p>
      <p className="leading-[1.55rem] text-sm text-faded">Proposed by {r.proposed_by_name}, {day(r.created_at)}{r.approved_by_name ? `; reviewed by ${r.approved_by_name}` : ""}</p>
      {changed.length > 0 && (
        <ul className="text-sm">
          {changed.map((k) => <li key={k} className="typed leading-[1.55rem]">{words(k)}: {show(active!.factors[k])} → <b>{show(r.factors[k])}</b></li>)}
        </ul>
      )}
      {r.status === "active" && (
        <ul className="text-sm">{EDITABLE.map((k) => <li key={k} className="typed leading-[1.55rem] flex justify-between"><span className="font-sans text-faded">{words(k)}</span>{show(r.factors[k])}</li>)}</ul>
      )}
      {r.status === "draft" && (
        <div className="mt-3 grid gap-2">
          {r.proposed_by === user.id && <p className="text-sm text-pending">You proposed this version, so someone else has to approve it.</p>}
          <div className="flex gap-2">
            <button className="btn flex-1" disabled={act.busy} onClick={() => review("approve")}>Approve and go live</button>
            <button className="btn-quiet" disabled={act.busy} onClick={() => review("reject")}>Reject</button>
          </div>
          <ErrorNote>{act.error}</ErrorNote>
        </div>
      )}
    </div>
  );
}

function Propose({ rules, onDone }: { rules: Rule[]; onDone: () => void }) {
  const actives = rules.filter((r) => r.status === "active");
  const [product, setProduct] = useState(actives[0]?.product_code ?? "motor");
  const base = actives.find((r) => r.product_code === product)!;
  const [vals, setVals] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const act = useAction();
  const value = (k: string) => vals[k] ?? show(base.factors[k]);
  return (
    <form className="sheet p-4 mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6 items-end" onSubmit={async (e) => {
      e.preventDefault();
      const factors = { ...base.factors };
      for (const k of EDITABLE) factors[k] = k === "refer_score" ? Number(value(k)) : value(k);
      if (await act.run(() => post("/api/rules", { product_code: product, factors, note }))) { setVals({}); setNote(""); onDone(); }
    }}>
      <h3 className="font-serif text-lg font-semibold sm:col-span-3 lg:col-span-6">Propose a new version</h3>
      <Field label="Product">
        <select className="input" value={product} onChange={(e) => { setProduct(e.target.value); setVals({}); }}>
          {actives.map((r) => <option key={r.product_code} value={r.product_code}>{r.product_code}</option>)}
        </select>
      </Field>
      {EDITABLE.map((k) => (
        <Field key={k} label={words(k)}><input className="input" value={value(k)} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></Field>
      ))}
      <Field label="Why the change" className="sm:col-span-2 lg:col-span-5"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Repair costs up 3% this year" /></Field>
      <button className="btn" disabled={act.busy}>Propose</button>
      <div className="sm:col-span-3 lg:col-span-6"><ErrorNote>{act.error}</ErrorNote></div>
    </form>
  );
}
