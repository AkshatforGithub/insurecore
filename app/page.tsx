"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { getDemoUser, homeFor } from "@/lib/session";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    const u = getDemoUser();
    router.replace(u ? homeFor(u) : "/login");
  }, [router]);
  return null;
}
