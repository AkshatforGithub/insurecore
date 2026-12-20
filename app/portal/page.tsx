"use client";
import Link from "next/link";
import { useState } from "react";
import { get } from "@/lib/api";
import type { ClaimRow, Page, Policy, Quote } from "@/lib/client-types";
import { ClaimCard, PolicyCard, QuoteCard } from "@/components/cards";
import { QuoteBuilder } from "@/components/quote-builder";
import { Empty, ErrorNote, Loading, PageHead, SectionHead, Shell, useAsync } from "@/components/ui";

export default function Portal() {
  return <Shell roles={["policyholder"]}><PortalBody /></Shell>;
}

function PortalBody() {
  const data = useAsync(async () => {
    const [policies, quotes, claims] = await Promise.all([get<Policy[]>("/api/policies"), get<Quote[]>("/api/quotes"), get<Page<ClaimRow>>("/api/claims")]);
    return { policies, quotes: quotes.filter((q) => ["quoted", "referred"].includes(q.status)), claims: claims.data };
  }, []);
  const [building, setBuilding] = useState(false);
  const [issued, setIssued] = useState<string | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  const d = data.data!;
  return (
    <>
      <PageHead title="My cover">Your policies, open quotes and claims. Open a card to see the full file.</PageHead>
      {issued && (
        <p role="status" className="sheet mt-4 px-4 py-3 border-l-4 border-approve text-sm">
          Payment received. Policy <Link className="typed underline font-bold" href={`/policies/${issued}`}>{issued}</Link> is issued and listed below.
        </p>
      )}
      {d.quotes.length > 0 && (
        <>
          <SectionHead aside="Accept a quote to pay and start cover">Quotes for you</SectionHead>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{d.quotes.map((q) => <QuoteCard key={q.id} q={q} canAccept onDone={(id) => { setIssued(id); data.reload(); }} />)}</div>
        </>
      )}
      <SectionHead>Policies</SectionHead>
      {d.policies.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{d.policies.map((p) => <PolicyCard key={p.id} p={p} />)}</div> : <Empty>No policies yet. Get a quote below to start cover.</Empty>}
      <SectionHead>Claims</SectionHead>
      {d.claims.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{d.claims.map((c) => <ClaimCard key={c.id} c={c} note={c.status === "incomplete" ? "Documents still needed" : c.status === "rejected" ? "You can appeal this decision" : undefined} />)}</div> : <Empty>No claims filed.</Empty>}
      <SectionHead aside={!building && <button className="btn-quiet" onClick={() => setBuilding(true)}>Get a new quote</button>}>New cover</SectionHead>
      {building ? <QuoteBuilder onCreated={() => { setBuilding(false); data.reload(); }} /> : <p className="text-sm text-faded">Price motor, home or travel cover and see how the premium is worked out.</p>}
    </>
  );
}
