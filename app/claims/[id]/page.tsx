"use client";
import Link from "next/link";
import { use, useState } from "react";
import { get, newKey, openDoc, post, postForm } from "@/lib/api";
import { day, Empty, ErrorNote, Field, Line, Loading, money, SectionHead, Shell, Stamp, useAction, useAsync, useUser, words } from "@/components/ui";

type Doc = { id: string; doc_type: string; filename: string; mime: string; size_bytes: number; sha256: string; created_at: string; uploaded_by: string };
type Claim = {
  id: string; policy_id: string; holder_id: string; coverage_code: string; loss_date: string; cause: string; description: string; amount_claimed: string; status: string;
  eligibility: { eligible: boolean; checks: { rule: string; ok: boolean; detail: string }[]; rechecked?: boolean }; assigned_officer: string | null; assessed_amount: string | null; payable_amount: string | null;
  assessment_note: string | null; first_approver: string | null; decided_by: string | null; decision_reason: string | null; decided_at: string | null; appeal_count: number; appeal_reason: string | null;
  version: number; created_at: string;
  policy: { id: string; product_name: string; effective_date: string; expiry_date: string; sum_insured: string };
  coverage: { code: string; name: string; limit_amount: string; deductible: string; required_docs: string[] };
  documents: Doc[]; missing_docs: string[]; paid_on_coverage: string;
  settlement: { id: string; amount: string; status: string; attempts: number; provider_ref: string | null; last_error: string | null; paid_at: string | null } | null;
  timeline: { action: string; actor_name: string | null; detail: Record<string, unknown>; at: string }[];
  holder: { name: string; national_id: string | null; email?: string; phone?: string | null };
};

export default function ClaimPage({ params }: PageProps<"/claims/[id]">) {
  const { id } = use(params);
  return <Shell><ClaimFolder id={id} /></Shell>;
}

function ClaimFolder({ id }: { id: string }) {
  const user = useUser()!;
  const claim = useAsync(() => get<Claim>(`/api/claims/${id}`), [id]);
  const [fresh, setFresh] = useState(false);
  if (claim.loading && !claim.data) return <Loading />;
  if (claim.error) return <ErrorNote>{claim.error}</ErrorNote>;
  const c = claim.data!;
  const done = () => { setFresh(true); claim.reload(); };
  const isHolder = user.id === c.holder_id;
  const isOfficer = user.role === "claims_officer" && c.assigned_officer === user.id;
  const canUpload = (isHolder || isOfficer) && ["incomplete", "under_review", "appealed"].includes(c.status);

  return (
    <>
      <div className="flex flex-wrap items-start gap-4 mb-5">
        <div>
          <p className="text-sm text-faded"><Link className="underline" href={`/policies/${c.policy_id}`}>{c.policy_id}</Link>, {c.policy.product_name}</p>
          <h1 className="typed text-3xl font-bold tracking-tight">{c.id}</h1>
        </div>
        <div className="ml-auto pt-2 scale-150 origin-top-right mr-6"><Stamp status={c.status} fresh={fresh} /></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid gap-6 content-start">
          <section className="index-card px-4 pt-2 pb-4">
            <p className="typed font-bold h-[1.85rem] flex items-end">Claim record</p>
            <div className="mt-2 grid sm:grid-cols-2 gap-x-6">
              <Line k="Claimant" v={c.holder.name} />
              <Line k="ID number" v={c.holder.national_id ?? "—"} />
              <Line k="Cover" v={c.coverage.name} />
              <Line k="Cause" v={words(c.cause)} />
              <Line k="Loss date" v={day(c.loss_date)} />
              <Line k="Reported" v={day(c.created_at)} />
              <Line k="Claimed" v={money(c.amount_claimed)} />
              <Line k="Limit / excess" v={`${money(c.coverage.limit_amount)} / ${money(c.coverage.deductible)}`} />
              <Line k="Assessed" v={money(c.assessed_amount)} />
              <Line k="Payable" v={<b>{money(c.payable_amount)}</b>} />
            </div>
            <p className="mt-2 leading-[1.55rem] text-[15px]">{c.description}</p>
            {c.assessment_note && <p className="leading-[1.55rem] text-sm"><span className="text-faded">Assessor:</span> <span className="typed">{c.assessment_note}</span></p>}
            {c.decision_reason && <p className="leading-[1.55rem] text-sm"><span className="text-faded">Decision:</span> <span className="typed">{c.decision_reason}</span></p>}
            {c.appeal_reason && <p className="leading-[1.55rem] text-sm"><span className="text-faded">Appeal:</span> <span className="typed">{c.appeal_reason}</span></p>}
          </section>

          <section>
            <SectionHead aside={c.eligibility.rechecked ? "re-run against the filing date" : "checked when the claim was filed"}>Policy checks</SectionHead>
            {c.eligibility.checks.length ? (
              <ul className="sheet p-4 grid gap-1 text-sm">
                {c.eligibility.checks.map((k) => (
                  <li key={k.rule} className="flex gap-2"><span className={`typed font-bold ${k.ok ? "text-approve" : "text-reject"}`}>{k.ok ? "✓" : "✗"}</span><span>{k.detail}</span></li>
                ))}
              </ul>
            ) : <Empty>No stored check results for this older claim.</Empty>}
          </section>

          <section>
            <SectionHead aside={c.missing_docs.length ? `still needed: ${c.missing_docs.map(words).join(", ")}` : "all required documents received"}>Evidence</SectionHead>
            <Evidence c={c} canUpload={canUpload} onUploaded={claim.reload} />
          </section>

          <section>
            <SectionHead>History</SectionHead>
            <ol className="sheet p-4 grid gap-2 text-sm">
              {c.timeline.map((t, i) => (
                <li key={i} className="grid grid-cols-[7.5rem_1fr] gap-3">
                  <span className="typed text-faded">{day(t.at)}</span>
                  <span><b>{words(t.action)}</b>{t.actor_name ? ` by ${t.actor_name}` : ""}</span>
                </li>
              ))}
              {!c.timeline.length && <li className="text-faded">No history recorded.</li>}
            </ol>
          </section>
        </div>

        <aside className="grid gap-4 content-start">
          <Actions c={c} onDone={done} />
          {c.settlement && (
            <div className="index-card px-4 pt-2 pb-4">
              <div className="flex items-baseline justify-between h-[1.85rem]"><span className="typed font-bold">{c.settlement.id}</span><Stamp status={c.settlement.status} /></div>
              <div className="mt-2">
                <Line k="Amount" v={money(c.settlement.amount)} />
                <Line k="Attempts" v={c.settlement.attempts} />
                <Line k="Bank ref" v={c.settlement.provider_ref ?? "—"} />
                {c.settlement.paid_at && <Line k="Paid" v={day(c.settlement.paid_at)} />}
                {c.settlement.last_error && <p className="text-sm text-reject leading-[1.55rem]">{c.settlement.last_error}</p>}
              </div>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function Evidence({ c, canUpload, onUploaded }: { c: Claim; canUpload: boolean; onUploaded: () => void }) {
  const [docType, setDocType] = useState(c.missing_docs[0] ?? c.coverage.required_docs[0] ?? "other");
  const [file, setFile] = useState<File | null>(null);
  const up = useAction();
  const open = useAction();
  return (
    <div className="grid gap-3">
      <ul className="grid gap-2 sm:grid-cols-2">
        {c.coverage.required_docs.map((r) => {
          const have = c.documents.filter((d) => d.doc_type === r);
          return (
            <li key={r} className={`sheet px-3 py-2 text-sm ${have.length ? "" : "outline-2 outline-dashed outline-pending/60"}`}>
              <p className="font-semibold">{words(r)}</p>
              {have.length ? have.map((d) => (
                <button key={d.id} className="block typed underline text-left break-all" onClick={() => open.run(() => openDoc(d.id))}>{d.filename}</button>
              )) : <p className="text-pending">Not uploaded</p>}
            </li>
          );
        })}
        {c.documents.filter((d) => !c.coverage.required_docs.includes(d.doc_type)).map((d) => (
          <li key={d.id} className="sheet px-3 py-2 text-sm">
            <p className="font-semibold">{words(d.doc_type)}</p>
            <button className="typed underline break-all" onClick={() => open.run(() => openDoc(d.id))}>{d.filename}</button>
          </li>
        ))}
      </ul>
      <ErrorNote>{open.error}</ErrorNote>
      {canUpload && (
        <form className="sheet p-3 flex flex-wrap items-end gap-3" onSubmit={async (e) => {
          e.preventDefault();
          if (!file) return up.setError("Choose a file first");
          const fd = new FormData(); fd.set("doc_type", docType); fd.set("file", file);
          const r = await up.run(() => postForm(`/api/claims/${c.id}/documents`, fd));
          if (r) { setFile(null); (e.target as HTMLFormElement).reset(); onUploaded(); }
        }}>
          <Field label="Document type">
            <select className="input" value={docType} onChange={(e) => setDocType(e.target.value)}>
              {[...c.coverage.required_docs, "other"].map((d) => <option key={d} value={d}>{words(d)}</option>)}
            </select>
          </Field>
          <Field label="File (PDF, PNG, JPEG or text, up to 2 MB)">
            <input type="file" className="input !py-1.5" accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <button className="btn" disabled={up.busy}>{up.busy ? "Uploading…" : "Upload"}</button>
          <div className="basis-full"><ErrorNote>{up.error}</ErrorNote></div>
        </form>
      )}
    </div>
  );
}

function Actions({ c, onDone }: { c: Claim; onDone: () => void }) {
  const user = useUser()!;
  const isOfficer = user.role === "claims_officer" && c.assigned_officer === user.id;
  const reviewing = ["under_review", "appealed"].includes(c.status);
  const cosigner = user.role === "claims_officer" && c.status === "awaiting_cosign" && c.first_approver !== user.id;

  if (user.id === c.holder_id && c.status === "rejected" && c.appeal_count === 0) return <AppealForm c={c} onDone={onDone} />;
  if (user.role === "finance" && c.status === "approved") return <PayForm c={c} onDone={onDone} />;
  if ((isOfficer && reviewing) || cosigner) {
    return (
      <>
        {isOfficer && reviewing && <AssessForm c={c} onDone={onDone} />}
        <DecideForm c={c} cosign={cosigner} onDone={onDone} />
      </>
    );
  }
  const note: Record<string, string> = {
    incomplete: "Waiting for the claimant's documents.",
    under_review: "With the assigned claims officer.",
    awaiting_cosign: c.first_approver === user.id ? "You approved this. A second officer has to co-sign it." : "Approved once; waiting for a co-signer.",
    approved: "Approved. Finance releases the payment.",
    settled: "Paid. This file is closed.",
    rejected: c.appeal_count ? "Rejected after appeal. This file is closed." : "Rejected. The claimant can appeal within 30 days.",
    appealed: "Under appeal with a different officer.",
  };
  return <div className="sheet p-4 text-sm">{note[c.status] ?? ""}</div>;
}

function AssessForm({ c, onDone }: { c: Claim; onDone: () => void }) {
  const [amount, setAmount] = useState(c.assessed_amount ?? c.amount_claimed);
  const [note, setNote] = useState(c.assessment_note ?? "");
  const act = useAction();
  return (
    <form className="sheet p-4 grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await act.run(() => post(`/api/claims/${c.id}/assess`, { version: c.version, assessed_amount: amount, note }))) onDone();
    }}>
      <h3 className="font-serif text-lg font-semibold">Assess the loss</h3>
      <Field label="Assessed loss ($)" hint={`Payable is capped at the limit left (${money(Number(c.coverage.limit_amount) - Number(c.paid_on_coverage))}) and reduced by the ${money(c.coverage.deductible)} excess.`}>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Assessment note"><textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn-quiet" disabled={act.busy}>{act.busy ? "Saving…" : "Save assessment"}</button>
      <ErrorNote>{act.error}</ErrorNote>
    </form>
  );
}

function DecideForm({ c, cosign, onDone }: { c: Claim; cosign: boolean; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const act = useAction();
  const decide = (decision: "approve" | "reject") => act.run(async () => {
    await post(`/api/claims/${c.id}/decision`, { version: c.version, decision, reason });
    onDone();
  });
  return (
    <div className="sheet p-4 grid gap-3">
      <h3 className="font-serif text-lg font-semibold">{cosign ? "Co-sign this approval" : "Decision"}</h3>
      {cosign && <p className="text-sm">Payouts over $10,000 need two officers. The first approval is in; check the file before you co-sign {money(c.payable_amount)}.</p>}
      <Field label="Reason (sent to the claimant)"><textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex gap-2">
        <button className="btn flex-1" disabled={act.busy} onClick={() => decide("approve")}>{cosign ? "Co-sign" : "Approve"}</button>
        <button className="btn-quiet flex-1" disabled={act.busy} onClick={() => decide("reject")}>Reject</button>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
    </div>
  );
}

function AppealForm({ c, onDone }: { c: Claim; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <form className="sheet p-4 grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await act.run(() => post(`/api/claims/${c.id}/appeal`, { reason }))) onDone(); }}>
      <h3 className="font-serif text-lg font-semibold">Appeal this decision</h3>
      <p className="text-sm">A different claims officer reviews your appeal. You can appeal once, within 30 days of the decision.</p>
      <Field label="Why the decision is wrong"><textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <button className="btn" disabled={act.busy}>{act.busy ? "Sending…" : "Send appeal"}</button>
      <ErrorNote>{act.error}</ErrorNote>
    </form>
  );
}

function PayForm({ c, onDone }: { c: Claim; onDone: () => void }) {
  const [key] = useState(() => newKey("stl"));
  const [bank, setBank] = useState<"ok" | "fail" | "timeout">("ok");
  const act = useAction();
  return (
    <div className="sheet p-4 grid gap-3">
      <h3 className="font-serif text-lg font-semibold">{c.settlement?.status === "failed" ? "Retry the payout" : "Release payment"}</h3>
      <p className="text-sm">Pays {money(c.payable_amount)} to {c.holder.name}. A claim can only ever be paid once; retrying a failed payout reuses the same payment.</p>
      <label className="text-sm flex items-center gap-2">
        <span className="text-faded">Sandbox bank</span>
        <select className="input !w-auto !min-h-8 !py-0.5" value={bank} onChange={(e) => setBank(e.target.value as typeof bank)}>
          <option value="ok">accepts</option><option value="fail">rejects</option><option value="timeout">times out</option>
        </select>
      </label>
      <button className="btn" disabled={act.busy} onClick={async () => {
        await act.run(() => post(`/api/claims/${c.id}/settle`, { simulate: bank }, { "idempotency-key": key }));
        onDone();
      }}>{act.busy ? "Paying…" : `Pay ${money(c.payable_amount)}`}</button>
      <ErrorNote>{act.error}</ErrorNote>
    </div>
  );
}
