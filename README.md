# InsureCore

**Live:** https://insurecore-sage.vercel.app

An insurance platform for policies, underwriting and claims, running on synthetic customers. Policyholders and agents get quotes and buy cover. Underwriters review referred quotes and approve rate changes. Claimants file claims and upload evidence. Claims officers assess and decide claims. Finance releases payouts. Administrators see reports, the audit trail and the incident checks.

Built with Next.js (App Router, TypeScript, Tailwind) and PostgreSQL (Neon), using plain `pg`, `zod` for validation and `decimal.js` for money.

## What it does

**Quotes and rating**
- Motor, home and travel products. Each product has primary and add-on coverages with limits, deductibles, waiting periods and the documents a claim needs.
- Premiums come from versioned rating rules. The rate is the sum insured × base rate, adjusted by age band, region, claims history and add-on loadings, with a minimum premium and then tax. Every line of the breakdown is a Decimal rounded half-up to 2 dp, and the total is the sum of the shown lines.
- A quote is referred to an underwriter when its risk score reaches the rule's threshold or the sum insured is above the automatic limit. The underwriter approves or declines it with a note.
- A new rule version is proposed by an admin and stays a draft until someone else approves it. The database refuses an approval by the rule's own author. Approving activates the new version and retires the old one. Policies keep the version they were sold on.

**Policies**
- Accepting a quote runs the identity check (a mock, done once per person), charges the premium in the payment sandbox and issues the policy, all in one transaction. Replaying the same idempotency key returns the same policy. A declined or timed-out charge issues nothing.
- Endorsements change the sum insured or add-ons mid-term. The price difference is charged or refunded pro rata for the days left. Optimistic locking on the policy version stops two edits from overwriting each other.
- Renewals open 60 days before expiry. A renewal is priced on today's active rule, with the holder one year older and the term's paid claims counted. The new term starts the day after the old one ends, and only one renewal can exist per policy.

**Claims**
- Every eligibility rule is checked and explained when a claim is filed: the policy is in force, the loss falls inside the term (both end dates count), the date is not in the future, the claim is inside the reporting window, the coverage is held, the waiting period has passed and the cause is not excluded. Ineligible claims are refused with the failed checks.
- A unique index on (policy, coverage, loss date) blocks duplicate claims, including two sent at the same moment.
- New claims start as `incomplete` and are assigned to the claims officer with the fewest open claims. Once every required document is uploaded, the claim moves to `under_review`.
- Assessment works out what is payable: the assessed loss, capped at the limit left on that coverage this term, minus the deductible.
- Decisions lock the claim row and check its version, so two officers approving at once get exactly one success. An approval paying more than $10,000 needs a second, different officer to co-sign; the database also refuses a one-person approval.
- A rejected claim can be appealed once, within 30 days, and goes to a different officer.
- A trigger in the database enforces the claim state machine: `incomplete → under_review → (awaiting_cosign →) approved → settled`, `under_review → rejected → appealed → approved | rejected`.

**Settlement**
- Finance pays an approved claim exactly once. `settlements.claim_id` is unique and the claim row is locked during payout. The same idempotency key replays the stored result, and any other key on a paid claim is refused.
- A failed or timed-out payout is saved as `failed` and retried on the same settlement row, with the same provider key, so a retry cannot pay twice.

**Evidence and access**
- Uploads (PDF, PNG, JPEG or text, up to 2 MB) are stored with a SHA-256 hash. Only the claimant, the assigned officer (or a co-signing officer) and admins can open a document. Every attempt, allowed or refused, is logged, and refusals also go to the audit trail.
- National ID numbers and contact details are masked for everyone except the person themself and admins.
- Roles are checked on every route. Record-level rules decide who sees which quotes, policies and claims.

**Operations**
- Reports cover claims filed per month by product, time to decision, claims by status and portfolio risk (claims per policy, average payout, loss ratio). Anomaly indicators flag early losses, claims near the limit, repeat claimants and late reports. They are indicators only and never change a claim.
- Incident checks look for double payouts, approvals with missing evidence, stored premiums that don't match a recompute on their rule version, failed or stuck payouts, stalled claims and refused document access. The seed data contains a wrong premium on `POL-2026-0003` and a timed-out payout on `CLM-2026-0006` for the checks to find.
- The audit log is append-only: a trigger refuses `UPDATE`, `DELETE` and `TRUNCATE`.
- Email and SMS go to a sandbox outbox.
- Every request is logged as structured JSON with a request id, which is returned in `x-request-id`. All errors share one shape: `{ error: { code, message, details? }, requestId }`. Health check: `GET /api/health`.

## Demo accounts

Pick one on the login page; there are no passwords.

| Account | Role | Good for |
|---|---|---|
| Nadia Rahman | Policyholder | Two policies (renewal open on the home policy), a quote to accept, several claims |
| Ben Okafor | Policyholder | A rejected claim to appeal, a claim waiting for a document |
| Chloe Martin | Policyholder | Identity check still pending, a quote waiting on underwriting |
| Tomás Silva | Agent | Quote desk for his three clients |
| Ingrid Vale | Underwriter | Referred quote, a draft motor rate change to approve |
| Ravi Menon | Claims officer | A water-damage claim ready to assess and decide |
| Sofia Lindqvist | Claims officer | Co-signs Ravi's $39,000 fire claim |
| Grace Kim | Finance officer | One payout ready to retry |
| Daniel Mensah | Administrator | Reports, incident checks, audit trail, proposing rate versions |

A full walkthrough:
1. As Tomás, quote for Chloe; a young driver with a prior claim is referred.
2. As Ingrid, approve the referral.
3. As Chloe, accept and pay. Her identity check runs and the policy is issued.
4. As Ben, file a claim and upload the documents.
5. As the assigned officer, assess and approve it.
6. As Grace, pay it.
7. As Daniel, see it in the reports and the audit trail.

## Run it locally

Requirements: Node 20+ and a PostgreSQL database (Neon or local).

```bash
npm install
cp .env.example .env.local        # set DATABASE_URL
npm run db:setup                  # creates the schema and loads the demo data (also resets it)
npm run dev                       # http://localhost:3000
```

Production build: `npm run build && npm start`.

## Tests

```bash
npm test
```

Vitest runs the route handlers directly against the database. Each file resets the demo data first.

| File | Covers |
|---|---|
| `tests/rating.test.ts` | Premium breakdown and rounding, referral rules, minimum premium, input validation, inclusive terms and month ends, pro-rata, every eligibility rule and its boundaries, payable capping, a 10,000-quote benchmark |
| `tests/policies.test.ts` | Agent and holder quoting, role refusals, referral → approval → KYC → pay → issue, idempotent replay, declined and timed-out cards, expiry, rule four-eyes in code and in the database, rule versioning, endorsement pro-rata and stale version, renewals |
| `tests/claims.test.ts` | Eligible filing and assignment, ineligible reasons, duplicate and simultaneous duplicate claims, evidence completeness, file type and size limits, document access for eight roles with logging, list and detail scoping, masking |
| `tests/settlement.test.ts` | Assessment maths, stale versions, two simultaneous approvals, co-sign by a second officer, evidence gate, one appeal inside the window, single payout with replay, simultaneous payouts, failed and timed-out payout retry, unapproved claims |
| `tests/ops.test.ts` | Analytics figures and that they change nothing, integrity findings, audit log immutability, pagination and access, outbox, health |

Other checks: `npx tsc --noEmit`, `npx eslint`, `npm run build`.

## API

- OpenAPI 3.1: `GET /api/openapi`
- Postman collection: `docs/InsureCore.postman_collection.json` (regenerate with `npm run docs:api`)
- Project write-up: `docs/InsureCore.pdf`
- 30-second walkthrough: `docs/InsureCore-demo.mp4`

| Method | Path | Who |
|---|---|---|
| GET | `/api/products` | anyone |
| GET / POST | `/api/rules` | staff / admin |
| POST | `/api/rules/{id}` | underwriter, admin (not the author) |
| GET / POST | `/api/quotes` | by role / policyholder, agent |
| POST | `/api/quotes/preview` | signed in |
| POST | `/api/quotes/{id}/decision` | underwriter |
| POST | `/api/quotes/{id}/accept` | the policyholder |
| GET | `/api/policies`, `/api/policies/{id}` | by role |
| POST | `/api/policies/{id}/endorse`, `/renew` | holder, their agent, admin |
| GET / POST | `/api/claims` | by role / holder, their agent |
| GET | `/api/claims/{id}` | by role and record |
| POST | `/api/claims/{id}/documents` | claimant, assigned officer |
| GET | `/api/documents/{id}` | claimant, assigned or co-signing officer, admin |
| POST | `/api/claims/{id}/assess`, `/decision` | claims officer |
| POST | `/api/claims/{id}/appeal` | claimant |
| POST | `/api/claims/{id}/settle` | finance |
| GET | `/api/settlements` | finance, admin |
| GET | `/api/analytics` | admin, underwriter, claims officer |
| GET | `/api/integrity`, `/api/audit` | admin |
| GET | `/api/notifications`, `/api/me`, `/api/health` | signed in / anyone |

Send the demo identity as the `x-demo-user` header, for example `curl -H 'x-demo-user: u-ravi' localhost:3000/api/claims`.

## Project layout

```
app/                 pages per role and app/api route handlers
components/          folder shell, cards, quote builder
lib/rating.ts        premium, pro-rata, eligibility and payable rules (pure, Decimal)
lib/quotes.ts        quoting, referral, accept → KYC → pay → issue
lib/policies.ts      policy views, endorsements, renewals
lib/claims.ts        filing, evidence, access rules, assessment, decisions, appeals
lib/settlement.ts    exactly-once payouts with retry
lib/rules.ts         rule versions with four-eyes approval
lib/ops.ts           analytics, incident checks, audit trail, outbox
lib/sandbox.ts       payment, payout and identity sandboxes with timeouts
db/schema.sql        tables, constraints, indexes and triggers
db/seed.sql          synthetic demo data
```
