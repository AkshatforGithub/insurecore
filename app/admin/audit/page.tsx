"use client";
import { useState } from "react";
import { get } from "@/lib/api";
import type { Page } from "@/lib/client-types";
import { day, ErrorNote, Loading, PageHead, Shell, useAsync, words } from "@/components/ui";

type Row = { id: string; entity: string; entity_id: string; action: string; actor_name: string | null; actor_role: string | null; detail: Record<string, unknown>; at: string };
const ENTITIES = ["", "quote", "policy", "claim", "settlement", "document", "rating_rule", "user"];
const LIMIT = 25;

export default function Audit() {
  return <Shell roles={["admin"]}><Body /></Shell>;
}

function Body() {
  const [entity, setEntity] = useState("");
  const [offset, setOffset] = useState(0);
  const list = useAsync(() => get<Page<Row>>(`/api/audit?limit=${LIMIT}&offset=${offset}${entity ? `&entity=${entity}` : ""}`), [entity, offset]);
  return (
    <>
      <PageHead title="Audit trail">Every important change, who made it and when. The database refuses edits and deletes on this log.</PageHead>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {ENTITIES.map((e) => (
          <button key={e} onClick={() => { setEntity(e); setOffset(0); }} aria-pressed={entity === e}
            className={`rounded-sm px-2.5 py-1 text-sm border ${entity === e ? "bg-ink text-card border-ink" : "border-ink/30 hover:border-ink"}`}>{e ? words(e) : "everything"}</button>
        ))}
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote>{list.error}</ErrorNote> : (
        <>
          <div className="sheet overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-faded border-b border-ink/15">
                <th className="p-2 font-semibold">When</th><th className="p-2 font-semibold">Record</th><th className="p-2 font-semibold">Action</th><th className="p-2 font-semibold">By</th><th className="p-2 font-semibold">Detail</th>
              </tr></thead>
              <tbody>{list.data!.data.map((r) => (
                <tr key={r.id} className="border-b border-ink/10 last:border-0 align-top">
                  <td className="p-2 whitespace-nowrap">{day(r.at)}</td>
                  <td className="p-2 typed whitespace-nowrap">{r.entity_id}</td>
                  <td className="p-2">{words(r.action)}</td>
                  <td className="p-2">{r.actor_name ?? "system"}</td>
                  <td className="p-2 typed text-xs break-all">{Object.keys(r.detail).length ? JSON.stringify(r.detail) : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-3 text-sm">
            <button className="btn-quiet" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>Newer</button>
            <span className="text-faded">{list.data!.total ? `${offset + 1}–${Math.min(offset + LIMIT, list.data!.total)} of ${list.data!.total}` : "No entries"}</span>
            <button className="btn-quiet" disabled={offset + LIMIT >= list.data!.total} onClick={() => setOffset(offset + LIMIT)}>Older</button>
          </div>
        </>
      )}
    </>
  );
}
