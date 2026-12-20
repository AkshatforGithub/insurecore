export type Role = "policyholder" | "agent" | "underwriter" | "claims_officer" | "finance" | "admin";
export type DemoUser = { id: string; name: string; role: Role; title: string };
export const ROLE_LABEL: Record<Role, string> = {
  policyholder: "Policyholder",
  agent: "Insurance agent",
  underwriter: "Underwriter",
  claims_officer: "Claims officer",
  finance: "Finance officer",
  admin: "Administrator",
};
