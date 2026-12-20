"use client";
import { useState } from "react";
import { get } from "@/lib/api";
import type { Quote } from "@/lib/client-types";
import { QuoteCard } from "@/components/cards";
import { QuoteBuilder } from "@/components/quote-builder";
import { Empty, ErrorNote, Field, Loading, PageHead, SectionHead, Shell, Stamp, useAsync } from "@/components/ui";

type Client = { id: string; name: string; email: string; phone: string | null; national_id: string | null; kyc_status: string; policies: number };

export default function Agent() {
  return <Shell roles={["agent"]}><AgentBody /></Shell>;
}

function AgentBody() {
  const data = useAsync(async () => {
    const [clients, quotes] = await Promise.all([get<Client[]>("/api/clients"), get<Quote[]>("/api/quotes")]);
    return { clients, quotes };
  }, []);
  const [holder, setHolder] = useState("");
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const { clients, quotes } = data.data!;
  const client = holder || clients[0]?.id;
  return (
    <>
      <PageHead title="Quote desk">Price cover for your clients. Quotes over the automatic limits go to an underwriter before the client can accept.</PageHead>
      <SectionHead>Clients</SectionHead>
      <div className="sheet overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-faded border-b border-ink/15">
            <th className="p-2 font-semibold">Name</th><th className="p-2 font-semibold">ID number</th><th className="p-2 font-semibold">Contact</th><th className="p-2 font-semibold">Identity check</th><th className="p-2 font-semibold text-right">Policies</th>
          </tr></thead>
          <tbody>{clients.map((c) => (
            <tr key={c.id} className="border-b border-ink/10 last:border-0">
              <td className="p-2 font-medium">{c.name}</td><td className="p-2 typed">{c.national_id}</td><td className="p-2">{c.email}</td>
              <td className="p-2"><Stamp status={c.kyc_status} /></td><td className="p-2 text-right typed">{c.policies}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <SectionHead>New quote</SectionHead>
      <Field label="Client" className="max-w-xs mb-3">
        <select className="input" value={client} onChange={(e) => setHolder(e.target.value)}>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <QuoteBuilder key={client} holderId={client} onCreated={data.reload} />
      <SectionHead aside="clients accept and pay from their own portal">Recent quotes</SectionHead>
      {quotes.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{quotes.slice(0, 9).map((q) => <QuoteCard key={q.id} q={q} />)}</div> : <Empty>No quotes yet.</Empty>}
    </>
  );
}
