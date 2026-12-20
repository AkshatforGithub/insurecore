"use client";
import { get } from "@/lib/api";
import { day, Empty, ErrorNote, Loading, PageHead, Shell, useAsync, useUser } from "@/components/ui";

type Msg = { id: number; channel: string; subject: string; body: string; created_at: string; user_name?: string };

export default function Messages() {
  return <Shell><Body /></Shell>;
}

function Body() {
  const user = useUser()!;
  const list = useAsync(() => get<Msg[]>("/api/notifications"), []);
  if (list.loading) return <Loading />;
  if (list.error) return <ErrorNote>{list.error}</ErrorNote>;
  return (
    <>
      <PageHead title={user.role === "admin" ? "Outbox" : "Messages"}>
        {user.role === "admin" ? "Every email and text the system has sent through the messaging sandbox." : "Emails and texts we have sent you."}
      </PageHead>
      {list.data!.length ? (
        <ul className="grid gap-3 max-w-3xl">
          {list.data!.map((m) => (
            <li key={m.id} className="sheet p-3">
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <b>{m.subject}</b>
                <span className="text-faded">{m.channel === "sms" ? "Text" : "Email"}{m.user_name ? ` to ${m.user_name}` : ""}, {day(m.created_at)}</span>
              </div>
              <p className="mt-1 text-sm">{m.body}</p>
            </li>
          ))}
        </ul>
      ) : <Empty>No messages yet.</Empty>}
    </>
  );
}
