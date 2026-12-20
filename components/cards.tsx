"use client";
import Link from "next/link";
import { useState } from "react";
import { newKey, post } from "@/lib/api";
import type { ClaimRow, Policy, Quote } from "@/lib/client-types";
import { day, ErrorNote, Line, money, Stamp, useAction, words } from "./ui";

export function PolicyCard({ p }: { p: Policy }) {
  return (
    <Link href={`/policies/${p.id}`} className="index-card block px-4 pt-2 pb-3 hover:-translate-y-0.5 transition-transform">
      <div className="flex items-baseline justify-between h-[1.85rem]">
        <span className="typed font-bold">{p.id}</span>
        <Stamp status={p.live_status} />
      </div>
      <p className="mt-2 font-serif text-lg leading-[1.55rem]">{p.product_name}</p>
      <Line k="Holder" v={p.holder_name} />
      <Line k="Cover" v={`${day(p.effective_date)} – ${day(p.expiry_date)}`} />
      <Line k="Sum insured" v={money(p.sum_insured)} />
      <Line k="Premium (net)" v={money(p.annual_premium)} />
      <Line k="Includes" v={p.coverages.map((c) => c.name).join(", ")} />
      {p.live_status === "active" && p.days_left <= 60 && <p className="text-sm text-pending font-semibold leading-[1.55rem]">Renewal is open: {p.days_left} days left</p>}
    </Link>
  );
}

export function ClaimCard({ c, note }: { c: ClaimRow; note?: string }) {
  return (
    <Link href={`/claims/${c.id}`} className="index-card block px-4 pt-2 pb-3 hover:-translate-y-0.5 transition-transform">
      <div className="flex items-baseline justify-between h-[1.85rem]">
        <span className="typed font-bold">{c.id}</span>
        <Stamp status={c.status} />
      </div>
      <p className="mt-2 leading-[1.55rem] font-medium">{c.holder_name}, {words(c.coverage_code)}</p>
      <Line k="Loss date" v={day(c.loss_date)} />
      <Line k="Claimed" v={money(c.amount_claimed)} />
      {c.payable_amount && <Line k="Payable" v={money(c.payable_amount)} />}
      {c.officer_name && <Line k="Officer" v={c.officer_name} />}
      {note && <p className="text-sm text-refer leading-[1.55rem]">{note}</p>}
    </Link>
  );
}

/** A quote the holder can accept and pay for in the sandbox. One idempotency key per quote keeps retries safe. */
export function QuoteCard({ q, canAccept, onDone }: { q: Quote; canAccept?: boolean; onDone?: (policyId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState<"ok" | "fail" | "timeout">("ok");
  const [key] = useState(() => newKey("pay"));
  const act = useAction();
  const [issued, setIssued] = useState<string | null>(null);
  return (
    <div className="index-card px-4 pt-2 pb-4">
      <div className="flex items-baseline justify-between h-[1.85rem]">
        <span className="typed font-bold">{q.id}</span>
        <Stamp status={issued ? "accepted" : q.status} fresh={!!issued} />
      </div>
      <p className="mt-2 font-serif text-lg leading-[1.55rem]">{q.product_name}{q.renewal_of ? " renewal" : ""}</p>
      <Line k="For" v={q.holder_name} />
      <Line k="Sum insured" v={money(q.inputs.sum_insured)} />
      <Line k="Total a year" v={<b>{money(q.total_premium)}</b>} />
      <Line k="Valid until" v={day(q.valid_until)} />
      {q.referral_reasons.length > 0 && q.status === "referred" && <p className="text-sm text-refer leading-[1.55rem]">With an underwriter: {q.referral_reasons.join("; ")}</p>}
      {q.uw_note && <p className="text-sm leading-[1.55rem]">Underwriter: <span className="typed">{q.uw_note}</span></p>}
      <button className="mt-1 text-sm underline text-faded" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide" : "Show"} how it was priced</button>
      {open && (
        <div className="mt-1 text-sm">
          {q.breakdown.lines.map((l) => <div key={l.label} className="flex justify-between leading-[1.55rem]"><span>{l.label}</span><span className="typed">{money(l.amount)}</span></div>)}
          <div className="flex justify-between leading-[1.55rem]"><span>Tax</span><span className="typed">{money(q.tax)}</span></div>
          <p className="text-xs text-faded">Rule version {q.rule_version}, risk score {q.risk_score}</p>
        </div>
      )}
      {canAccept && q.status === "quoted" && !issued && (
        <div className="mt-3 grid gap-2">
          <label className="text-sm flex items-center gap-2">
            <span className="text-faded">Sandbox card</span>
            <select className="input !w-auto !min-h-8 !py-0.5" value={card} onChange={(e) => setCard(e.target.value as typeof card)}>
              <option value="ok">approves</option><option value="fail">declines</option><option value="timeout">times out</option>
            </select>
          </label>
          <button className="btn" disabled={act.busy} onClick={async () => {
            const r = await act.run(() => post<{ policy: { id: string } }>(`/api/quotes/${q.id}/accept`, { simulate: card }, { "idempotency-key": key }));
            if (r) { setIssued(r.policy.id); onDone?.(r.policy.id); }
          }}>{act.busy ? "Charging…" : `Accept and pay ${money(q.total_premium)}`}</button>
          <ErrorNote>{act.error}</ErrorNote>
        </div>
      )}
      {issued && <p className="mt-2 text-sm text-approve font-semibold">Policy <Link className="underline" href={`/policies/${issued}`}>{issued}</Link> is issued.</p>}
    </div>
  );
}
