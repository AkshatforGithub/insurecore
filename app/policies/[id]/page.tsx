"use client";
import Link from "next/link";
import { use, useState } from "react";
import { get, post } from "@/lib/api";
import type { Policy, Product, Quote } from "@/lib/client-types";
import { QuoteCard } from "@/components/cards";
import { day, Empty, ErrorNote, Field, Line, Loading, money, SectionHead, Shell, Stamp, useAction, useAsync, useUser, words } from "@/components/ui";

type Detail = Policy & {
  holder: { name: string; national_id: string | null; email?: string; phone?: string | null; kyc_status: string };
  endorsements: { id: string; effective_date: string; old_premium: string; new_premium: string; premium_delta: string; change: { sum_insured?: string; addons?: string[] }; created_at: string }[];
  claims: { id: string; coverage_code: string; loss_date: string; amount_claimed: string; status: string }[];
  renewal: { id: string; status: string; total_premium: string; valid_until: string } | null;
};

export default function PolicyPage({ params }: PageProps<"/policies/[id]">) {
  const { id } = use(params);
  return <Shell><PolicyFile id={id} /></Shell>;
}

function PolicyFile({ id }: { id: string }) {
  const user = useUser()!;
  const data = useAsync(async () => {
    const [p, products] = await Promise.all([get<Detail>(`/api/policies/${id}`), get<Product[]>("/api/products")]);
    const quote = p.renewal ? (await get<Quote[]>("/api/quotes").catch(() => [] as Quote[])).find((q) => q.id === p.renewal!.id) ?? null : null;
    return { p, product: products.find((x) => x.code === p.product_code)!, quote };
  }, [id]);
  const renew = useAction();
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const { p, product, quote } = data.data!;
  const canChange = ["policyholder", "agent", "admin"].includes(user.role) && p.live_status === "active";

  return (
    <>
      <div className="flex flex-wrap items-start gap-4 mb-5">
        <div>
          <p className="text-sm text-faded">{p.product_name}, rated on rule v{p.rule_version}</p>
          <h1 className="typed text-3xl font-bold tracking-tight">{p.id}</h1>
        </div>
        <div className="ml-auto pt-2 scale-150 origin-top-right mr-6"><Stamp status={p.live_status} /></div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid gap-6 content-start">
          <section className="index-card px-4 pt-2 pb-4">
            <p className="typed font-bold h-[1.85rem] flex items-end">Schedule</p>
            <div className="mt-2 grid sm:grid-cols-2 gap-x-6">
              <Line k="Policyholder" v={p.holder.name} />
              <Line k="ID number" v={p.holder.national_id ?? "—"} />
              <Line k="Starts" v={day(p.effective_date)} />
              <Line k="Ends" v={day(p.expiry_date)} />
              <Line k="Sum insured" v={money(p.sum_insured)} />
              <Line k="Net premium" v={money(p.annual_premium)} />
              <Line k="Region" v={p.inputs.region} />
              <Line k="Age / prior claims" v={`${p.inputs.age} / ${p.inputs.prior_claims}`} />
              {p.renewed_from && <Line k="Renewal of" v={<Link className="underline" href={`/policies/${p.renewed_from}`}>{p.renewed_from}</Link>} />}
              <Line k="Record version" v={p.version} />
            </div>
          </section>
          <section>
            <SectionHead>Coverages</SectionHead>
            <div className="sheet overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-faded border-b border-ink/15"><th className="p-2 font-semibold">Cover</th><th className="p-2 font-semibold text-right">Limit</th><th className="p-2 font-semibold text-right">Excess</th></tr></thead>
                <tbody>{p.coverages.map((c) => (
                  <tr key={c.code} className="border-b border-ink/10 last:border-0"><td className="p-2">{c.name}</td><td className="p-2 text-right typed">{money(c.limit)}</td><td className="p-2 text-right typed">{money(c.deductible)}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <p className="mt-2 text-sm text-faded">Not covered: {product.exclusions.map((e) => e.description.toLowerCase()).join("; ")}.</p>
          </section>
          <section>
            <SectionHead>Claims on this policy</SectionHead>
            {p.claims.length ? (
              <ul className="sheet divide-y divide-ink/10 text-sm">
                {p.claims.map((c) => (
                  <li key={c.id} className="p-2 flex flex-wrap items-center gap-3">
                    <Link href={`/claims/${c.id}`} className="typed underline font-bold">{c.id}</Link>
                    <span>{words(c.coverage_code)}, {day(c.loss_date)}</span>
                    <span className="typed ml-auto">{money(c.amount_claimed)}</span><Stamp status={c.status} />
                  </li>
                ))}
              </ul>
            ) : <Empty>No claims.</Empty>}
          </section>
          <section>
            <SectionHead>Changes</SectionHead>
            {p.endorsements.length ? (
              <ul className="sheet divide-y divide-ink/10 text-sm">
                {p.endorsements.map((e) => (
                  <li key={e.id} className="p-2 flex flex-wrap gap-3">
                    <span className="typed font-bold">{e.id}</span>
                    <span>from {day(e.effective_date)}: {e.change.sum_insured ? `sum insured ${money(e.change.sum_insured)}` : ""}{e.change.addons ? ` add-ons ${e.change.addons.map(words).join(", ") || "none"}` : ""}</span>
                    <span className="ml-auto typed">{Number(e.premium_delta) >= 0 ? "charged" : "refunded"} {money(Math.abs(Number(e.premium_delta)))}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No mid-term changes.</Empty>}
          </section>
        </div>
        <aside className="grid gap-4 content-start">
          {canChange && <EndorseForm p={p} product={product} onDone={data.reload} />}
          {quote ? <QuoteCard q={quote} canAccept={user.id === p.holder_id} onDone={data.reload} /> : p.renewal ? (
            <div className="sheet p-4 text-sm">Renewal {p.renewal.id} is {p.renewal.status}.</div>
          ) : canChange && (
            <div className="sheet p-4 grid gap-2">
              <h3 className="font-serif text-lg font-semibold">Renewal</h3>
              <p className="text-sm">{p.days_left <= 60 ? `Renewal is open. The new term starts the day after ${day(p.expiry_date)} and is priced on today's rates.` : `Renewal opens 60 days before the end date (${p.days_left} days left).`}</p>
              <button className="btn" disabled={renew.busy || p.days_left > 60} onClick={async () => { if (await renew.run(() => post(`/api/policies/${p.id}/renew`))) data.reload(); }}>Prepare renewal offer</button>
              <ErrorNote>{renew.error}</ErrorNote>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function EndorseForm({ p, product, onDone }: { p: Policy; product: Product; onDone: () => void }) {
  const [si, setSi] = useState(p.inputs.sum_insured);
  const [addons, setAddons] = useState<string[]>(p.inputs.addons);
  const act = useAction();
  const [result, setResult] = useState<string | null>(null);
  return (
    <form className="sheet p-4 grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const r = await act.run(() => post<{ endorsement: { premium_delta: string } }>(`/api/policies/${p.id}/endorse`, { version: p.version, sum_insured: si, addons }));
      if (r) { setResult(`Updated. Premium adjustment for the rest of the term: ${money(r.endorsement.premium_delta)}.`); onDone(); }
    }}>
      <h3 className="font-serif text-lg font-semibold">Change cover</h3>
      <Field label="Sum insured ($)"><input className="input" inputMode="decimal" value={si} onChange={(e) => setSi(e.target.value)} /></Field>
      <fieldset>
        <legend className="label">Add-ons</legend>
        {product.coverages.filter((c) => c.kind === "addon").map((c) => (
          <label key={c.code} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={addons.includes(c.code)} onChange={() => setAddons(addons.includes(c.code) ? addons.filter((a) => a !== c.code) : [...addons, c.code])} />
            {c.name}
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-faded">Charged or refunded pro rata for the days left in the term.</p>
      <button className="btn" disabled={act.busy}>{act.busy ? "Saving…" : "Save change"}</button>
      <ErrorNote>{act.error}</ErrorNote>
      {result && <p className="text-sm text-approve">{result}</p>}
    </form>
  );
}
