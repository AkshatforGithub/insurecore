-- InsureCore schema. Re-runnable: drops everything first.
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE quote_seq START 1001;
CREATE SEQUENCE policy_seq START 1;
CREATE SEQUENCE claim_seq START 1;
CREATE SEQUENCE endorsement_seq START 1;
CREATE SEQUENCE payment_seq START 1;
CREATE SEQUENCE settlement_seq START 1;

CREATE TABLE users (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL UNIQUE,
  phone       text,
  role        text NOT NULL CHECK (role IN ('policyholder','agent','underwriter','claims_officer','finance','admin')),
  national_id text,                       -- sensitive: masked for everyone but the holder and admins
  kyc_status  text NOT NULL DEFAULT 'not_required' CHECK (kyc_status IN ('not_required','pending','verified','failed')),
  agent_id    text REFERENCES users(id),  -- a policyholder's servicing agent
  CHECK (role <> 'policyholder' OR national_id IS NOT NULL)
);

CREATE TABLE products (
  code        text PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL,
  causes      text[] NOT NULL,           -- loss causes a claimant can pick
  term_months int NOT NULL DEFAULT 12 CHECK (term_months BETWEEN 1 AND 24),
  report_window_days int NOT NULL DEFAULT 90 CHECK (report_window_days > 0)
);

CREATE TABLE coverages (
  product_code  text NOT NULL REFERENCES products(code),
  code          text NOT NULL,
  name          text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('primary','addon')),
  limit_amount  numeric(14,2) CHECK (limit_amount > 0),   -- NULL: limit equals the sum insured
  deductible    numeric(14,2) NOT NULL CHECK (deductible >= 0),
  waiting_days  int NOT NULL DEFAULT 0 CHECK (waiting_days >= 0),
  required_docs text[] NOT NULL,
  PRIMARY KEY (product_code, code)
);

CREATE TABLE exclusions (
  product_code text NOT NULL REFERENCES products(code),
  cause        text NOT NULL,
  description  text NOT NULL,
  PRIMARY KEY (product_code, cause)
);

-- Versioned rating rules. A new version is proposed as a draft and goes live only when a
-- second person (an underwriter) approves it.
CREATE TABLE rating_rules (
  id           text PRIMARY KEY,
  product_code text NOT NULL REFERENCES products(code),
  version      int NOT NULL CHECK (version > 0),
  factors      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired','rejected')),
  note         text NOT NULL DEFAULT '',
  proposed_by  text NOT NULL REFERENCES users(id),
  approved_by  text REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  UNIQUE (product_code, version),
  CONSTRAINT four_eyes CHECK (approved_by IS NULL OR approved_by <> proposed_by),
  CHECK (status NOT IN ('active','retired') OR approved_by IS NOT NULL)
);
CREATE UNIQUE INDEX one_active_rule ON rating_rules (product_code) WHERE status = 'active';

CREATE TABLE quotes (
  id           text PRIMARY KEY DEFAULT ('QTE-' || nextval('quote_seq')),
  holder_id    text NOT NULL REFERENCES users(id),
  created_by   text NOT NULL REFERENCES users(id),
  product_code text NOT NULL REFERENCES products(code),
  rule_id      text NOT NULL REFERENCES rating_rules(id),
  inputs       jsonb NOT NULL,
  breakdown    jsonb NOT NULL,
  net_premium  numeric(14,2) NOT NULL CHECK (net_premium > 0),
  tax          numeric(14,2) NOT NULL CHECK (tax >= 0),
  total_premium numeric(14,2) NOT NULL CHECK (total_premium = net_premium + tax),
  risk_score   int NOT NULL,
  referral_reasons text[] NOT NULL DEFAULT '{}',
  status       text NOT NULL CHECK (status IN ('quoted','referred','declined','accepted','expired')),
  uw_note      text,
  uw_by        text REFERENCES users(id),
  renewal_of   text,                     -- policy id when this is a renewal offer
  valid_until  date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quotes_status ON quotes (status);
CREATE INDEX quotes_holder ON quotes (holder_id);
-- Only one live renewal offer per policy.
CREATE UNIQUE INDEX one_renewal ON quotes (renewal_of) WHERE renewal_of IS NOT NULL AND status IN ('quoted','referred','accepted');

CREATE TABLE premium_payments (
  id              text PRIMARY KEY DEFAULT ('PAY-' || lpad(nextval('payment_seq')::text, 5, '0')),
  idempotency_key text NOT NULL UNIQUE,
  quote_id        text REFERENCES quotes(id),
  policy_id       text,
  kind            text NOT NULL CHECK (kind IN ('premium','endorsement','refund')),
  amount          numeric(14,2) NOT NULL,
  provider_ref    text NOT NULL,
  status          text NOT NULL CHECK (status IN ('succeeded','failed')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE policies (
  id            text PRIMARY KEY DEFAULT ('POL-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('policy_seq')::text, 4, '0')),
  holder_id     text NOT NULL REFERENCES users(id),
  agent_id      text REFERENCES users(id),
  product_code  text NOT NULL REFERENCES products(code),
  quote_id      text NOT NULL UNIQUE REFERENCES quotes(id),
  rule_id       text NOT NULL REFERENCES rating_rules(id),
  inputs        jsonb NOT NULL,
  sum_insured   numeric(14,2) NOT NULL CHECK (sum_insured > 0),
  annual_premium numeric(14,2) NOT NULL CHECK (annual_premium > 0),  -- net premium, tax excluded
  effective_date date NOT NULL,
  expiry_date   date NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  renewed_from  text REFERENCES policies(id),
  version       int NOT NULL DEFAULT 1,
  issued_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (expiry_date > effective_date)
);
CREATE INDEX policies_holder ON policies (holder_id);
CREATE UNIQUE INDEX one_renewal_term ON policies (renewed_from) WHERE renewed_from IS NOT NULL;
ALTER TABLE quotes ADD FOREIGN KEY (renewal_of) REFERENCES policies(id);
ALTER TABLE premium_payments ADD FOREIGN KEY (policy_id) REFERENCES policies(id);

CREATE TABLE policy_coverages (
  policy_id     text NOT NULL REFERENCES policies(id),
  coverage_code text NOT NULL,
  limit_amount  numeric(14,2) NOT NULL CHECK (limit_amount > 0),
  deductible    numeric(14,2) NOT NULL CHECK (deductible >= 0),
  PRIMARY KEY (policy_id, coverage_code)
);

CREATE TABLE endorsements (
  id            text PRIMARY KEY DEFAULT ('END-' || lpad(nextval('endorsement_seq')::text, 4, '0')),
  policy_id     text NOT NULL REFERENCES policies(id),
  effective_date date NOT NULL,
  change        jsonb NOT NULL,
  before        jsonb NOT NULL,
  after         jsonb NOT NULL,
  old_premium   numeric(14,2) NOT NULL,
  new_premium   numeric(14,2) NOT NULL,
  premium_delta numeric(14,2) NOT NULL,
  created_by    text NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE claims (
  id               text PRIMARY KEY DEFAULT ('CLM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('claim_seq')::text, 4, '0')),
  policy_id        text NOT NULL REFERENCES policies(id),
  holder_id        text NOT NULL REFERENCES users(id),
  coverage_code    text NOT NULL,
  loss_date        date NOT NULL,
  cause            text NOT NULL,
  description      text NOT NULL,
  amount_claimed   numeric(14,2) NOT NULL CHECK (amount_claimed > 0),
  status           text NOT NULL CHECK (status IN ('incomplete','under_review','awaiting_cosign','approved','rejected','appealed','settled','withdrawn')),
  eligibility      jsonb NOT NULL,
  assigned_officer text REFERENCES users(id),
  assessed_amount  numeric(14,2) CHECK (assessed_amount >= 0),
  payable_amount   numeric(14,2) CHECK (payable_amount >= 0),
  assessment_note  text,
  first_approver   text REFERENCES users(id),
  decided_by       text REFERENCES users(id),
  decision_reason  text,
  decided_at       timestamptz,
  appeal_count     int NOT NULL DEFAULT 0 CHECK (appeal_count BETWEEN 0 AND 1),
  appeal_reason    text,
  version          int NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (policy_id, coverage_code) REFERENCES policy_coverages(policy_id, coverage_code),
  CONSTRAINT cosign_two_people CHECK (status <> 'approved' OR first_approver IS NULL OR decided_by IS NULL OR first_approver <> decided_by)
);
CREATE INDEX claims_queue ON claims (status, assigned_officer);
CREATE INDEX claims_policy ON claims (policy_id);
-- One live claim per policy, coverage and loss date: the duplicate-claim guard.
CREATE UNIQUE INDEX no_duplicate_claim ON claims (policy_id, coverage_code, loss_date) WHERE status <> 'withdrawn';

-- Allowed claim status changes. Anything else raises 'invalid status transition'.
CREATE FUNCTION claim_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF (OLD.status, NEW.status) IN (
    ('incomplete','under_review'), ('incomplete','withdrawn'),
    ('under_review','approved'), ('under_review','awaiting_cosign'), ('under_review','rejected'), ('under_review','withdrawn'),
    ('awaiting_cosign','approved'), ('awaiting_cosign','rejected'),
    ('rejected','appealed'),
    ('appealed','approved'), ('appealed','awaiting_cosign'), ('appealed','rejected'),
    ('approved','settled')
  ) THEN
    NEW.version := OLD.version + 1;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid status transition % -> %', OLD.status, NEW.status USING ERRCODE = '23514';
END $$;
CREATE TRIGGER claim_status BEFORE UPDATE OF status ON claims FOR EACH ROW EXECUTE FUNCTION claim_transition();

CREATE TABLE documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id    text NOT NULL REFERENCES claims(id),
  doc_type    text NOT NULL,
  filename    text NOT NULL,
  mime        text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg','text/plain')),
  size_bytes  int NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  sha256      text NOT NULL,
  content     bytea NOT NULL,
  uploaded_by text NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_claim ON documents (claim_id);

CREATE TABLE doc_access_log (
  id          bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents(id),
  user_id     text NOT NULL REFERENCES users(id),
  allowed     boolean NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE settlements (
  id              text PRIMARY KEY DEFAULT ('STL-' || lpad(nextval('settlement_seq')::text, 5, '0')),
  claim_id        text NOT NULL UNIQUE REFERENCES claims(id),   -- a claim is paid at most once
  idempotency_key text NOT NULL UNIQUE,
  amount          numeric(14,2) NOT NULL CHECK (amount > 0),
  status          text NOT NULL CHECK (status IN ('pending','succeeded','failed')),
  attempts        int NOT NULL DEFAULT 0,
  provider_ref    text,
  last_error      text,
  created_by      text NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  paid_at         timestamptz
);

CREATE TABLE kyc_checks (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id),
  result     text NOT NULL CHECK (result IN ('verified','failed')),
  reason     text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id),
  channel    text NOT NULL CHECK (channel IN ('email','sms')),
  subject    text NOT NULL,
  body       text NOT NULL,
  status     text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Append-only audit history.
CREATE TABLE audit_log (
  id        bigserial PRIMARY KEY,
  entity    text NOT NULL,
  entity_id text NOT NULL,
  action    text NOT NULL,
  actor     text,
  detail    jsonb NOT NULL DEFAULT '{}',
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity ON audit_log (entity, entity_id);
CREATE FUNCTION audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_immutable();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_log EXECUTE FUNCTION audit_immutable();
