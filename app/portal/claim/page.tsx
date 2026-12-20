"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiFail, get, post } from "@/lib/api";
import type { Policy, Product } from "@/lib/client-types";
import { Empty, ErrorNote, Field, Loading, PageHead, Shell, useAsync, words } from "@/components/ui";

type Check = { rule: string; ok: boolean; detail: string };

export default function FileClaim() {
  return <Shell roles={["policyholder"]}><FileClaimBody /></Shell>;
}

function FileClaimBody() {
  const router = useRouter();
  const data = useAsync(async () => {
    const [policies, products] = await Promise.all([get<Policy[]>("/api/policies"), get<Product[]>("/api/products")]);
    return { policies: policies.filter((p) => p.live_status === "active"), products };
  }, []);
  const [form, setForm] = useState({ policy_id: "", coverage_code: "", cause: "", loss_date: "", amount_claimed: "", description: "" });
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<Check[]>([]);
  const [busy, setBusy] = useState(false);
  if (data.loading) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const { policies, products } = data.data!;
  if (!policies.length) return <Empty>You have no policy in force to claim on.</Empty>;
  const policy = policies.find((p) => p.id === form.policy_id) ?? policies[0];
  const product = products.find((p) => p.code === policy.product_code)!;
  const coverage = policy.coverages.find((c) => c.code === form.coverage_code) ?? policy.coverages[0];
  const required = product.coverages.find((c) => c.code === coverage.code)?.required_docs ?? [];
  const cause = form.cause || product.causes[0];
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v, ...(k === "policy_id" ? { coverage_code: "", cause: "" } : {}) }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setFailed([]);
    try {
      const c = await post<{ id: string }>("/api/claims", { ...form, policy_id: policy.id, coverage_code: coverage.code, cause });
      router.push(`/claims/${c.id}`);
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof ApiFail && Array.isArray(err.details)) setFailed(err.details as Check[]);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="File a claim">We check the claim against your policy as soon as you send it. You add photos and documents on the next screen.</PageHead>
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <form onSubmit={submit} className="sheet p-4 sm:p-5 grid gap-4 sm:grid-cols-2 content-start">
          <Field label="Policy" className="sm:col-span-2">
            <select className="input" value={policy.id} onChange={(e) => set("policy_id", e.target.value)}>
              {policies.map((p) => <option key={p.id} value={p.id}>{p.id}: {p.product_name}</option>)}
            </select>
          </Field>
          <Field label="What is damaged or lost">
            <select className="input" value={coverage.code} onChange={(e) => set("coverage_code", e.target.value)}>
              {policy.coverages.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Cause">
            <select className="input" value={cause} onChange={(e) => set("cause", e.target.value)}>
              {product.causes.map((c) => <option key={c} value={c}>{words(c)}</option>)}
            </select>
          </Field>
          <Field label="Date of the loss"><input type="date" className="input" required value={form.loss_date} onChange={(e) => set("loss_date", e.target.value)} /></Field>
          <Field label="Amount you are claiming ($)"><input className="input" inputMode="decimal" required value={form.amount_claimed} onChange={(e) => set("amount_claimed", e.target.value)} /></Field>
          <Field label="What happened" className="sm:col-span-2">
            <textarea className="input min-h-28" required minLength={10} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
          <div className="sm:col-span-2 flex flex-wrap gap-3 items-center">
            <button className="btn" disabled={busy}>{busy ? "Checking…" : "Send claim"}</button>
          </div>
          <div className="sm:col-span-2 grid gap-2">
            <ErrorNote>{error}</ErrorNote>
            {failed.length > 0 && (
              <ul className="text-sm grid gap-1">{failed.map((f) => <li key={f.rule} className="typed text-reject">✗ {f.detail}</li>)}</ul>
            )}
          </div>
        </form>
        <aside className="index-card px-4 pt-2 pb-4 self-start text-sm">
          <p className="typed font-bold h-[1.85rem] flex items-end">Before you send</p>
          <p className="mt-3 leading-[1.55rem]">You will need: <b>{required.map(words).join(", ")}</b>.</p>
          <p className="leading-[1.55rem]">Report within {product.report_window_days} days of the loss.</p>
          <p className="leading-[1.55rem]">Not covered: {product.exclusions.map((e) => e.description.toLowerCase()).join("; ")}.</p>
        </aside>
      </div>
    </>
  );
}
