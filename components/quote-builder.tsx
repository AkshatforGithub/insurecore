"use client";
import { useEffect, useState } from "react";
import { get, post } from "@/lib/api";
import type { Breakdown, Product, Quote } from "@/lib/client-types";
import { ErrorNote, Field, money, Stamp, useAction, useAsync, words } from "./ui";

type Preview = { breakdown: Breakdown; riskScore: number; referralReasons: string[]; status: string; rule_version: number };

/** Quote form with a live, line-by-line premium worked out by the server's rating engine. */
export function QuoteBuilder({ holderId, onCreated }: { holderId?: string; onCreated: (q: Quote) => void }) {
  const products = useAsync(() => get<Product[]>("/api/products"), []);
  const [form, setForm] = useState({ product_code: "motor", sum_insured: "20000", age: "35", region: "", prior_claims: "0", addons: [] as string[] });
  const product = products.data?.find((p) => p.code === form.product_code);
  const region = form.region || product?.regions[0] || "";
  const payload = { ...form, region, holder_id: holderId, age: Number(form.age), prior_claims: Number(form.prior_claims) };
  const payloadKey = JSON.stringify(payload);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const save = useAction();

  useEffect(() => {
    if (!region) return;
    const t = setTimeout(() => {
      post<Preview>("/api/quotes/preview", JSON.parse(payloadKey)).then((p) => { setPreview(p); setPreviewError(null); }).catch((e) => { setPreview(null); setPreviewError(e.message); });
    }, 250);
    return () => clearTimeout(t);
  }, [payloadKey, region]);

  const set = (k: keyof typeof form, v: string | string[]) => setForm((f) => ({ ...f, [k]: v, ...(k === "product_code" ? { region: "", addons: [] } : {}) }));
  const toggle = (code: string) => set("addons", form.addons.includes(code) ? form.addons.filter((a) => a !== code) : [...form.addons, code]);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
      <form className="sheet p-4 sm:p-5 grid gap-4 sm:grid-cols-2 content-start"
        onSubmit={async (e) => { e.preventDefault(); const q = await save.run(() => post<Quote>("/api/quotes", payload)); if (q) onCreated(q); }}>
        <Field label="Product" className="sm:col-span-2">
          <select className="input" value={form.product_code} onChange={(e) => set("product_code", e.target.value)}>
            {products.data?.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          </select>
        </Field>
        {product && <p className="sm:col-span-2 -mt-2 text-sm text-faded">{product.description}</p>}
        <Field label="Sum insured ($)"><input className="input" inputMode="decimal" value={form.sum_insured} onChange={(e) => set("sum_insured", e.target.value)} /></Field>
        <Field label={form.product_code === "motor" ? "Main driver's age" : "Policyholder's age"}><input className="input" inputMode="numeric" value={form.age} onChange={(e) => set("age", e.target.value)} /></Field>
        <Field label="Region">
          <select className="input" value={region} onChange={(e) => set("region", e.target.value)}>
            {product?.regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Claims in the last 3 years"><input className="input" inputMode="numeric" value={form.prior_claims} onChange={(e) => set("prior_claims", e.target.value)} /></Field>
        <fieldset className="sm:col-span-2">
          <legend className="label">Cover</legend>
          <ul className="grid gap-1.5">
            {product?.coverages.map((c) => (
              <li key={c.code}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={c.kind === "primary" || form.addons.includes(c.code)} disabled={c.kind === "primary"} onChange={() => toggle(c.code)} />
                  <span className="font-medium">{c.name}</span>
                  <span className="text-faded">limit {c.limit ? money(c.limit) : "sum insured"}, excess {money(c.deductible)}{c.waiting_days ? `, ${c.waiting_days}-day wait` : ""}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button className="btn" disabled={save.busy || !preview}>{save.busy ? "Saving…" : preview?.status === "referred" ? "Save and send to underwriting" : "Save quote"}</button>
          <ErrorNote>{save.error}</ErrorNote>
        </div>
      </form>

      <aside className="index-card px-4 pt-2 pb-4 self-start" aria-live="polite">
        <div className="flex items-baseline justify-between h-[1.85rem]">
          <span className="typed font-bold">Premium worksheet</span>
          {preview && <span className="text-xs text-faded">rule v{preview.rule_version}</span>}
        </div>
        {previewError && <p className="mt-3 text-sm text-reject">{previewError}</p>}
        {preview && (
          <div className="mt-3">
            {preview.breakdown.lines.map((l) => (
              <div key={l.label} className="flex justify-between gap-2 leading-[1.55rem] text-sm">
                <span title={l.detail}>{words(l.label)}</span><span className="typed">{money(l.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between leading-[1.55rem] text-sm border-t border-ink/40"><span>Net premium</span><span className="typed">{money(preview.breakdown.net)}</span></div>
            <div className="flex justify-between leading-[1.55rem] text-sm"><span>Tax</span><span className="typed">{money(preview.breakdown.tax)}</span></div>
            <div className="flex justify-between leading-[1.55rem] font-bold"><span>Total a year</span><span className="typed">{money(preview.breakdown.total)}</span></div>
            <div className="mt-3 flex items-center gap-3">
              <Stamp status={preview.status === "referred" ? "referred" : "quoted"} />
              <span className="text-xs text-faded">risk score {preview.riskScore}</span>
            </div>
            {preview.referralReasons.map((r) => <p key={r} className="mt-2 text-sm text-refer">{r}</p>)}
          </div>
        )}
      </aside>
    </div>
  );
}
