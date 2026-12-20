"use client";
import { useRouter } from "next/navigation";
import { DEMO_USERS } from "@/lib/demo";
import { homeFor, setDemoUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/types";

export default function Login() {
  const router = useRouter();
  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
        <div className="text-card max-w-2xl">
          <h1 className="font-serif text-5xl sm:text-6xl font-semibold tracking-tight">InsureCore</h1>
          <p className="mt-4 text-lg text-card/85 leading-relaxed">
            Quotes, policies and claims, kept in one set of files. Every premium is priced from a versioned rule,
            every claim is checked against its policy, and every payout happens once.
          </p>
        </div>

        <div className="mt-10">
          <div className="inline-block rounded-t-md bg-manila px-5 pt-2 pb-1.5 text-sm font-semibold">Choose who to sign in as</div>
          <div className="bg-manila rounded-b-md rounded-tr-md p-4 sm:p-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 shadow-[0_18px_30px_-18px_rgba(0,0,0,0.6)]">
            {DEMO_USERS.map((u, i) => (
              <button key={u.id}
                className="index-card text-left px-4 pt-2 pb-4 hover:-translate-y-0.5 transition-transform focus-visible:-translate-y-0.5"
                style={{ transform: `rotate(${[-0.6, 0.4, -0.2, 0.7, -0.5, 0.3, -0.7, 0.5, -0.3][i]}deg)` }}
                onClick={() => { setDemoUser(u); router.push(homeFor(u)); }}>
                <span className="flex items-baseline justify-between h-[1.85rem]">
                  <span className="typed font-bold text-[15px]">{u.name}</span>
                  <span className="text-xs text-faded">{ROLE_LABEL[u.role]}</span>
                </span>
                <span className="block mt-3 typed text-sm leading-[1.55rem] text-ink/80">{u.title}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-6 text-sm text-card/70 max-w-2xl">
          Demo accounts on synthetic data. Payments, identity checks and messages run against built-in sandboxes.
        </p>
      </div>
    </div>
  );
}
