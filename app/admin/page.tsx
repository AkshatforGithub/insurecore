"use client";
import Link from "next/link";
import { useState } from "react";
import { get } from "@/lib/api";
import { ErrorNote, Loading, money, PageHead, SectionHead, Shell, Stamp, useAsync, words } from "@/components/ui";

type Analytics = {
  monthly: { month: string; product_code: string; claims: number }[];
  by_status: { status: string; n: number }[];
  processing: { product_code: string; decided: number; avg_days: string; median_days: string }[];
  risk: { product_code: string; name: string; policies: number; claims: number; premium: string; paid: string; avg_severity: string; frequency: string; loss_ratio: string }[];
  anomalies: { id: string; holder_name: string; status: string; amount_claimed: string; flags: string[] }[];
  note: string;
};

// Categorical slots validated against the card surface; colour follows the product, never its rank.
const SERIES: Record<string, string> = { home: "#257de0", motor: "#f47230", travel: "#00b894" };
const FLAG_TEXT: Record<string, string> = {
  early_loss: "loss within 30 days of cover starting", near_limit: "claimed 90%+ of the limit",
  repeat_claimant: "3+ earlier claims in 180 days", late_report: "reported 45+ days after the loss",
};

export default function Admin() {
  return <Shell roles={["admin"]}><Body /></Shell>;
}

function Body() {
  const a = useAsync(() => get<Analytics>("/api/analytics"), []);
  if (a.loading) return <Loading />;
  if (a.error) return <ErrorNote>{a.error}</ErrorNote>;
  const d = a.data!;
  return (
    <>
      <PageHead title="Reports">Claims activity, processing time and portfolio risk from live data. {d.note}</PageHead>
      <SectionHead>Claims filed per month</SectionHead>
      <MonthlyChart rows={d.monthly} />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section>
          <SectionHead>Time to decision</SectionHead>
          <Table head={["Product", "Decided", "Average days", "Median days"]} rows={d.processing.map((p) => [p.product_code, p.decided, p.avg_days, p.median_days])} />
        </section>
        <section>
          <SectionHead>Claims by status</SectionHead>
          <div className="sheet p-3 flex flex-wrap gap-x-5 gap-y-3">
            {d.by_status.map((s) => <span key={s.status} className="flex items-center gap-2 text-sm"><Stamp status={s.status} /><span className="typed font-bold">{s.n}</span></span>)}
          </div>
        </section>
      </div>
      <SectionHead aside="loss ratio = paid ÷ premium collected">Portfolio risk</SectionHead>
      <Table head={["Product", "Policies", "Claims", "Claims per policy", "Premium", "Paid", "Average payout", "Loss ratio"]}
        rows={d.risk.map((r) => [r.name, r.policies, r.claims, r.frequency, money(r.premium), money(r.paid), money(r.avg_severity), r.loss_ratio])} />
      <SectionHead aside="for a person to review; nothing is decided automatically">Anomaly indicators</SectionHead>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {d.anomalies.map((x) => (
          <li key={x.id} className="index-card px-4 pt-2 pb-3">
            <div className="flex items-baseline justify-between h-[1.85rem]"><Link href={`/claims/${x.id}`} className="typed font-bold underline">{x.id}</Link><Stamp status={x.status} /></div>
            <p className="mt-2 leading-[1.55rem] text-sm">{x.holder_name}, {money(x.amount_claimed)}</p>
            {x.flags.map((f) => <p key={f} className="leading-[1.55rem] text-sm text-pending">{FLAG_TEXT[f] ?? words(f)}</p>)}
          </li>
        ))}
      </ul>
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="sheet overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-faded border-b border-ink/15">{head.map((h, i) => <th key={h} className={`p-2 font-semibold ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} className="border-b border-ink/10 last:border-0">{r.map((v, j) => <td key={j} className={`p-2 ${j ? "text-right typed" : ""}`}>{v}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Stacked monthly bars, 12 months, with a hover readout and a table view for exact numbers. */
function MonthlyChart({ rows }: { rows: Analytics["monthly"] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [asTable, setAsTable] = useState(false);
  const months: string[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const products = Object.keys(SERIES);
  const val = (m: string, p: string) => rows.find((r) => r.month === m && r.product_code === p)?.claims ?? 0;
  const max = Math.max(1, ...months.map((m) => products.reduce((s, p) => s + val(m, p), 0)));
  const label = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).slice(0, 3);
  const H = 160;
  return (
    <div className="sheet p-4">
      <div className="flex flex-wrap items-center gap-4 text-sm mb-3">
        {products.map((p) => <span key={p} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm" style={{ background: SERIES[p] }} />{p}</span>)}
        <span className="ml-auto text-faded min-h-5">
          {hover ? `${label(hover)}: ${products.map((p) => `${p} ${val(hover, p)}`).join(", ")}` : "Hover a month for its numbers"}
        </span>
        <button className="btn-quiet !min-h-8 !py-0.5" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>{asTable ? "Show chart" : "Show table"}</button>
      </div>
      {asTable ? (
        <Table head={["Month", ...products]} rows={months.map((m) => [label(m), ...products.map((p) => val(m, p))])} />
      ) : (
        <div className="grid grid-cols-12 gap-1.5 sm:gap-3 items-end border-b border-ink/30" style={{ height: H + 20 }} role="img" aria-label="Claims filed per month by product">
          {months.map((m) => {
            const total = products.reduce((s, p) => s + val(m, p), 0);
            return (
              <div key={m} className="flex flex-col items-stretch justify-end h-full cursor-default" onMouseEnter={() => setHover(m)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(m)} tabIndex={0} aria-label={`${label(m)}: ${total} claims`}>
                {total > 0 && <span className="text-center typed text-xs mb-0.5">{total}</span>}
                <div className="flex flex-col-reverse gap-[2px] mx-auto w-full max-w-9">
                  {products.map((p) => {
                    const v = val(m, p);
                    return v ? <div key={p} style={{ height: (v / max) * H, background: SERIES[p], opacity: hover && hover !== m ? 0.45 : 1 }} className="first:rounded-b-none last:rounded-t" /> : null;
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!asTable && <div className="grid grid-cols-12 gap-1.5 sm:gap-3 mt-1">{months.map((m) => <span key={m} className="text-center text-[10px] sm:text-xs text-faded">{label(m)}</span>)}</div>}
    </div>
  );
}
