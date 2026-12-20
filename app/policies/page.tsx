"use client";
import { get } from "@/lib/api";
import type { Policy } from "@/lib/client-types";
import { PolicyCard } from "@/components/cards";
import { Empty, ErrorNote, Loading, PageHead, Shell, useAsync } from "@/components/ui";

export default function Policies() {
  return <Shell roles={["agent", "underwriter", "admin", "policyholder"]}><PoliciesBody /></Shell>;
}

function PoliciesBody() {
  const list = useAsync(() => get<Policy[]>("/api/policies"), []);
  if (list.loading) return <Loading />;
  if (list.error) return <ErrorNote>{list.error}</ErrorNote>;
  return (
    <>
      <PageHead title="Policies">Policies in force and upcoming renewals.</PageHead>
      {list.data!.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{list.data!.map((p) => <PolicyCard key={p.id} p={p} />)}</div> : <Empty>No policies yet.</Empty>}
    </>
  );
}
