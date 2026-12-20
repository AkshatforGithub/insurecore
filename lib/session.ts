"use client";
import type { DemoUser, Role } from "./types";

export const SESSION_KEY = "insurecore-user";

export const getDemoUser = (): DemoUser | null => {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null"); } catch { return null; }
};
export const setDemoUser = (u: DemoUser | null) => {
  if (u) localStorage.setItem(SESSION_KEY, JSON.stringify(u));
  else localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("storage"));
};

const HOME: Record<Role, string> = {
  policyholder: "/portal", agent: "/agent", underwriter: "/underwriting", claims_officer: "/claims", finance: "/finance", admin: "/admin",
};
export const homeFor = (u: DemoUser) => HOME[u.role];
