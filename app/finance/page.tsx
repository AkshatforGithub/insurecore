"use client";
import Link from "next/link";
import { get } from "@/lib/api";
import type { ClaimRow, Page } from "@/lib/client-types";
import { ClaimCard } from "@/components/cards";
import { day, Empty, ErrorNote, Loading, money, PageHead, SectionHead, Shell, Stamp, useAsync } from "@/components/ui";

type Settlement = { id: string; claim_id: string; holder_name: string; amount: string; status: string; attempts: number; last_error: string | null; created_at: string; paid_at: string | null };

export default function Finance() {
  return <Shell roles={["finance"]}><Body /></Shell>;
}

function Body() {
  const data = useAsync(async () => {
    const [claims, settlements] = await Promise.all([get<Page<ClaimRow>>("/api/claims?status=approved"), get<Settlement[]>("/api/settlements")]);
    return { claims: claims.data, settlements };
  }, []);
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const { claims, settlements } = data.data!;
  return (
    <>
      <PageHead title="Payouts">Approved claims ready to pay. Each claim can be paid once; a failed payout is retried on the same payment.</PageHead>
      <SectionHead aside={money(claims.reduce((s, c) => s + Number(c.payable_amount), 0))}>Ready to pay</SectionHead>
      {claims.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{claims.map((c) => <ClaimCard key={c.id} c={c} note={c.settlement_status === "failed" ? "Last payout failed: retry" : undefined} />)}</div> : <Empty>Nothing to pay right now.</Empty>}
      <SectionHead>Payment history</SectionHead>
      <div className="sheet overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-faded border-b border-ink/15">
            <th className="p-2 font-semibold">Payment</th><th className="p-2 font-semibold">Claim</th><th className="p-2 font-semibold">Payee</th><th className="p-2 font-semibold text-right">Amount</th>
            <th className="p-2 font-semibold text-right">Attempts</th><th className="p-2 font-semibold">Date</th><th className="p-2 font-semibold">Status</th>
          </tr></thead>
          <tbody>{settlements.map((s) => (
            <tr key={s.id} className="border-b border-ink/10 last:border-0">
              <td className="p-2 typed">{s.id}</td><td className="p-2"><Link className="typed underline" href={`/claims/${s.claim_id}`}>{s.claim_id}</Link></td>
              <td className="p-2">{s.holder_name}</td><td className="p-2 text-right typed">{money(s.amount)}</td><td className="p-2 text-right typed">{s.attempts}</td>
              <td className="p-2">{day(s.paid_at ?? s.created_at)}</td><td className="p-2"><Stamp status={s.status} />{s.last_error && <span className="block text-xs text-reject mt-1">{s.last_error}</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
