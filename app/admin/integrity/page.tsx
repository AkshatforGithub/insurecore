"use client";
import Link from "next/link";
import { get } from "@/lib/api";
import { ErrorNote, Loading, PageHead, Shell, useAsync, words } from "@/components/ui";

type Finding = { check: string; title: string; severity: "high" | "medium" | "low"; items: Record<string, unknown>[] };
const SEV = { high: "border-reject text-reject", medium: "border-pending text-pending", low: "border-refer text-refer" };
const linkFor = (k: string, v: unknown) =>
  k === "claim_id" ? <Link className="underline" href={`/claims/${v}`}>{String(v)}</Link> : k === "policy_id" ? <Link className="underline" href={`/policies/${v}`}>{String(v)}</Link> : Array.isArray(v) ? v.join(", ") : String(v ?? "—");

export default function Integrity() {
  return <Shell roles={["admin"]}><Body /></Shell>;
}

function Body() {
  const f = useAsync(() => get<Finding[]>("/api/integrity"), []);
  if (f.loading && !f.data) return <Loading />;
  if (f.error) return <ErrorNote>{f.error}</ErrorNote>;
  return (
    <>
      <PageHead title="Incident checks">
        Queries an investigator runs first: double payments, approvals without evidence, premiums that don&apos;t match their rule, stuck payouts and claims, refused document access.
      </PageHead>
      <button className="btn-quiet mb-4" onClick={f.reload}>Run checks again</button>
      <div className="grid gap-4">
        {f.data!.map((x) => (
          <section key={x.check} className={`sheet p-4 border-l-4 ${x.items.length ? SEV[x.severity].split(" ")[0] : "border-approve"}`}>
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-serif text-lg font-semibold">{x.title}</h2>
              <span className={`ml-auto text-sm font-semibold ${x.items.length ? SEV[x.severity].split(" ")[1] : "text-approve"}`}>
                {x.items.length ? `${x.items.length} found, ${x.severity} severity` : "Clear"}
              </span>
            </div>
            {x.items.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-faded border-b border-ink/15">{Object.keys(x.items[0]).map((k) => <th key={k} className="p-1.5 font-semibold">{words(k)}</th>)}</tr></thead>
                  <tbody>{x.items.map((it, i) => (
                    <tr key={i} className="border-b border-ink/10 last:border-0">{Object.entries(it).map(([k, v]) => <td key={k} className="p-1.5 typed">{linkFor(k, v)}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
