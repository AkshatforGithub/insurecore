"use client";
import { useState } from "react";
import { get } from "@/lib/api";
import type { ClaimRow, Page } from "@/lib/client-types";
import { ClaimCard } from "@/components/cards";
import { Empty, ErrorNote, Loading, PageHead, SectionHead, Shell, useAsync, useUser, words } from "@/components/ui";

export default function Claims() {
  return <Shell roles={["claims_officer", "admin"]}><Body /></Shell>;
}

const STATUSES = ["", "incomplete", "under_review", "awaiting_cosign", "approved", "rejected", "appealed", "settled"];

function Body() {
  const user = useUser()!;
  const [status, setStatus] = useState("");
  const list = useAsync(() => get<Page<ClaimRow>>(`/api/claims?limit=100${status ? `&status=${status}` : ""}`), [status]);
  if (list.loading && !list.data) return <Loading />;
  if (list.error) return <ErrorNote>{list.error}</ErrorNote>;
  const rows = list.data!.data;

  if (user.role === "admin") {
    return (
      <>
        <PageHead title="All claims">Every claim on the books, newest first.</PageHead>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s}
              className={`rounded-sm px-2.5 py-1 text-sm border ${status === s ? "bg-ink text-card border-ink" : "border-ink/30 hover:border-ink"}`}>{s ? words(s) : "all"}</button>
          ))}
        </div>
        {rows.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rows.map((c) => <ClaimCard key={c.id} c={c} />)}</div> : <Empty>No claims with that status.</Empty>}
      </>
    );
  }

  const mine = rows.filter((c) => c.assigned_officer === user.id);
  const groups = [
    { title: "Ready for your decision", rows: mine.filter((c) => ["under_review", "appealed"].includes(c.status)), empty: "Nothing waiting. Claims arrive here once their documents are complete." },
    { title: "Waiting for your co-sign", rows: rows.filter((c) => c.status === "awaiting_cosign" && c.first_approver !== user.id), empty: "No large payouts need your signature." },
    { title: "Waiting on documents or a co-signer", rows: mine.filter((c) => c.status === "incomplete" || (c.status === "awaiting_cosign" && c.first_approver === user.id)), empty: "None." },
    { title: "Decided", rows: mine.filter((c) => ["approved", "rejected", "settled"].includes(c.status)), empty: "None yet." },
  ];
  return (
    <>
      <PageHead title="My claims">Claims assigned to you, plus large approvals from colleagues that need a second signature.</PageHead>
      {groups.map((g) => (
        <section key={g.title}>
          <SectionHead aside={String(g.rows.length)}>{g.title}</SectionHead>
          {g.rows.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{g.rows.map((c) => <ClaimCard key={c.id} c={c} />)}</div> : <Empty>{g.empty}</Empty>}
        </section>
      ))}
    </>
  );
}
