"use client";
import { useState } from "react";
import { get, post } from "@/lib/api";
import type { Quote } from "@/lib/client-types";
import { day, Empty, ErrorNote, Field, Line, Loading, money, PageHead, SectionHead, Shell, Stamp, useAction, useAsync, words } from "@/components/ui";

export default function Underwriting() {
  return <Shell roles={["underwriter"]}><Body /></Shell>;
}

function Body() {
  const data = useAsync(() => get<Quote[]>("/api/quotes"), []);
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const referred = data.data!.filter((q) => q.status === "referred");
  const decided = data.data!.filter((q) => q.uw_note).slice(0, 8);
  return (
    <>
      <PageHead title="Referrals">Quotes the rating rules could not accept on their own. Approve to let the client buy at the quoted price, or decline.</PageHead>
      <SectionHead aside={`${referred.length} waiting`}>Waiting for you</SectionHead>
      {referred.length ? <div className="grid gap-4 lg:grid-cols-2">{referred.map((q) => <Referral key={q.id} q={q} onDone={data.reload} />)}</div> : <Empty>No referred quotes. New referrals land here.</Empty>}
      <SectionHead>Recent decisions</SectionHead>
      {decided.length ? (
        <ul className="sheet divide-y divide-ink/10 text-sm">
          {decided.map((q) => (
            <li key={q.id} className="p-2 flex flex-wrap items-center gap-3">
              <span className="typed font-bold">{q.id}</span><span>{q.holder_name}, {q.product_name}</span>
              <span className="text-faded typed">{q.uw_note}</span><span className="ml-auto"><Stamp status={q.status} /></span>
            </li>
          ))}
        </ul>
      ) : <Empty>No decisions yet.</Empty>}
    </>
  );
}

function Referral({ q, onDone }: { q: Quote; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction();
  const decide = (decision: "approve" | "decline") => act.run(async () => { await post(`/api/quotes/${q.id}/decision`, { decision, note }); onDone(); });
  return (
    <div className="index-card px-4 pt-2 pb-4">
      <div className="flex items-baseline justify-between h-[1.85rem]"><span className="typed font-bold">{q.id}</span><Stamp status="referred" /></div>
      <p className="mt-2 font-serif text-lg leading-[1.55rem]">{q.holder_name}, {q.product_name}</p>
      <div className="grid sm:grid-cols-2 gap-x-6">
        <Line k="Sum insured" v={money(q.inputs.sum_insured)} />
        <Line k="Age" v={q.inputs.age} />
        <Line k="Region" v={q.inputs.region} />
        <Line k="Prior claims" v={q.inputs.prior_claims} />
        <Line k="Add-ons" v={q.inputs.addons.map(words).join(", ") || "none"} />
        <Line k="Risk score" v={q.risk_score} />
        <Line k="Premium" v={money(q.total_premium)} />
        <Line k="Quoted" v={day(q.created_at)} />
      </div>
      {q.referral_reasons.map((r) => <p key={r} className="text-sm text-refer leading-[1.55rem]">{r}</p>)}
      <Field label="Note to the client" className="mt-3"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason for your decision" /></Field>
      <div className="mt-3 flex gap-2">
        <button className="btn flex-1" disabled={act.busy} onClick={() => decide("approve")}>Approve</button>
        <button className="btn-quiet flex-1" disabled={act.busy} onClick={() => decide("decline")}>Decline</button>
      </div>
      <div className="mt-2"><ErrorNote>{act.error}</ErrorNote></div>
    </div>
  );
}
