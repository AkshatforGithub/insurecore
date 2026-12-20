import type { DemoUser } from "./types";

/** Demo accounts shown on the login page. They match the users table seed. */
export const DEMO_USERS: DemoUser[] = [
  { id: "u-nadia", name: "Nadia Rahman", role: "policyholder", title: "Motor and home cover, two open claims" },
  { id: "u-ben", name: "Ben Okafor", role: "policyholder", title: "A rejected claim he can still appeal" },
  { id: "u-chloe", name: "Chloe Martin", role: "policyholder", title: "First quote waiting on underwriting" },
  { id: "u-tomas", name: "Tomás Silva", role: "agent", title: "Services three clients" },
  { id: "u-ingrid", name: "Ingrid Vale", role: "underwriter", title: "Referred quotes and rate changes" },
  { id: "u-ravi", name: "Ravi Menon", role: "claims_officer", title: "Home and motor claims" },
  { id: "u-sofia", name: "Sofia Lindqvist", role: "claims_officer", title: "Co-signs large payouts" },
  { id: "u-grace", name: "Grace Kim", role: "finance", title: "Releases settlements" },
  { id: "u-admin", name: "Daniel Mensah", role: "admin", title: "Reporting, audit and incident checks" },
];
