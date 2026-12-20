-- Synthetic demo data. Dates are relative to today so the demo stays current.
INSERT INTO users (id, name, email, phone, role, national_id, kyc_status, agent_id) VALUES
 ('u-tomas','Tomás Silva','tomas@insurecore.test','+15550100','agent',NULL,'not_required',NULL),
 ('u-nadia','Nadia Rahman','nadia@example.test','+15550111','policyholder','NR482913','verified','u-tomas'),
 ('u-ben','Ben Okafor','ben@example.test','+15550122','policyholder','BO735120','verified','u-tomas'),
 ('u-chloe','Chloe Martin','chloe@example.test','+15550133','policyholder','CM209384','pending','u-tomas'),
 ('u-ingrid','Ingrid Vale','ingrid@insurecore.test','+15550144','underwriter',NULL,'not_required',NULL),
 ('u-ravi','Ravi Menon','ravi@insurecore.test','+15550155','claims_officer',NULL,'not_required',NULL),
 ('u-sofia','Sofia Lindqvist','sofia@insurecore.test','+15550166','claims_officer',NULL,'not_required',NULL),
 ('u-grace','Grace Kim','grace@insurecore.test','+15550177','finance',NULL,'not_required',NULL),
 ('u-admin','Daniel Mensah','daniel@insurecore.test','+15550188','admin',NULL,'not_required',NULL);

INSERT INTO products (code, name, description, causes, term_months, report_window_days) VALUES
 ('motor','Motor Comprehensive','Private car cover: collision as standard, theft and glass as add-ons.',
   ARRAY['collision','theft','vandalism','glass_breakage','racing','drunk_driving','wear_and_tear'], 12, 60),
 ('home','Home Shield','Buildings cover against fire, with water damage and burglary add-ons.',
   ARRAY['fire','storm','burst_pipe','break_in','flood','war','neglect'], 12, 90),
 ('travel','Travel Plus','Annual multi-trip medical cover, with baggage and cancellation add-ons.',
   ARRAY['illness','accident','lost_baggage','delayed_baggage','trip_cancelled','pre_existing','extreme_sports'], 12, 30);

INSERT INTO coverages (product_code, code, name, kind, limit_amount, deductible, waiting_days, required_docs) VALUES
 ('motor','collision','Collision damage','primary',NULL,500,0,ARRAY['photo','repair_estimate']),
 ('motor','theft','Theft of vehicle','addon',NULL,1000,14,ARRAY['police_report']),
 ('motor','glass','Windscreen & glass','addon',2000,100,0,ARRAY['photo']),
 ('home','fire','Fire & smoke','primary',NULL,1000,0,ARRAY['photo','fire_report']),
 ('home','water_damage','Escape of water','addon',25000,750,0,ARRAY['photo','repair_estimate']),
 ('home','burglary','Burglary','addon',15000,500,14,ARRAY['police_report','receipt']),
 ('travel','medical','Emergency medical','primary',NULL,100,0,ARRAY['medical_report','receipt']),
 ('travel','baggage','Baggage','addon',3000,50,0,ARRAY['receipt','airline_report']),
 ('travel','cancellation','Trip cancellation','addon',5000,0,7,ARRAY['booking_proof']);

INSERT INTO exclusions (product_code, cause, description) VALUES
 ('motor','racing','Racing, rallies or speed trials'),
 ('motor','drunk_driving','Driving over the legal alcohol limit'),
 ('motor','wear_and_tear','Wear, tear and mechanical breakdown'),
 ('home','flood','Flooding from rivers or the sea'),
 ('home','war','War, invasion or civil unrest'),
 ('home','neglect','Gradual damage from lack of maintenance'),
 ('travel','pre_existing','Undeclared pre-existing medical conditions'),
 ('travel','extreme_sports','Extreme sports not on the schedule'),
 ('travel','trip_cancelled','Cancellation for reasons not listed in the policy wording');

INSERT INTO rating_rules (id, product_code, version, factors, status, note, proposed_by, approved_by, created_at, activated_at) VALUES
 ('rr-motor-1','motor',1,'{"base_rate": "0.030", "min_premium": "350.00", "tax_rate": "0.08", "age_bands": [{"max": 24, "factor": "1.45", "points": 30}, {"max": 64, "factor": "1.00", "points": 0}, {"max": 100, "factor": "1.20", "points": 15}], "region_factors": {"urban": "1.15", "suburban": "1.00", "rural": "0.90"}, "region_points": {"urban": 10}, "claim_loading": "0.15", "claim_points": 20, "addon_loadings": {"theft": "0.12", "glass": "0.05"}, "refer_score": 60, "min_sum_insured": "3000", "max_sum_insured": "80000", "high_value_share": "0.8", "high_value_points": 15}','active','Launch rates','u-admin','u-ingrid', now() - interval '400 days', now() - interval '399 days'),
 ('rr-home-1','home',1,'{"base_rate": "0.0025", "min_premium": "200.00", "tax_rate": "0.05", "age_bands": [{"max": 24, "factor": "1.20", "points": 10}, {"max": 100, "factor": "1.00", "points": 0}], "region_factors": {"urban": "1.10", "suburban": "1.00", "rural": "1.05"}, "region_points": {}, "claim_loading": "0.20", "claim_points": 25, "addon_loadings": {"water_damage": "0.25", "burglary": "0.20"}, "refer_score": 60, "min_sum_insured": "50000", "max_sum_insured": "900000", "high_value_share": "0.8", "high_value_points": 15}','active','Launch rates','u-admin','u-ingrid', now() - interval '400 days', now() - interval '399 days'),
 ('rr-travel-1','travel',1,'{"base_rate": "0.012", "min_premium": "60.00", "tax_rate": "0.00", "age_bands": [{"max": 39, "factor": "1.00", "points": 0}, {"max": 64, "factor": "1.30", "points": 10}, {"max": 100, "factor": "2.10", "points": 35}], "region_factors": {"domestic": "0.80", "europe": "1.00", "worldwide": "1.60"}, "region_points": {"worldwide": 10}, "claim_loading": "0.10", "claim_points": 15, "addon_loadings": {"baggage": "0.15", "cancellation": "0.30"}, "refer_score": 50, "min_sum_insured": "5000", "max_sum_insured": "250000", "high_value_share": "0.8", "high_value_points": 15}','active','Launch rates','u-admin','u-ingrid', now() - interval '400 days', now() - interval '399 days'),
 ('rr-motor-2','motor',2,'{"base_rate": "0.031", "min_premium": "350.00", "tax_rate": "0.08", "age_bands": [{"max": 24, "factor": "1.45", "points": 30}, {"max": 64, "factor": "1.00", "points": 0}, {"max": 100, "factor": "1.20", "points": 15}], "region_factors": {"urban": "1.15", "suburban": "1.00", "rural": "0.90"}, "region_points": {"urban": 10}, "claim_loading": "0.15", "claim_points": 20, "addon_loadings": {"theft": "0.12", "glass": "0.05"}, "refer_score": 60, "min_sum_insured": "3000", "max_sum_insured": "80000", "high_value_share": "0.8", "high_value_points": 15}','draft','Repair-cost inflation: base rate 0.030 to 0.031','u-admin',NULL, now() - interval '1 day', NULL);

INSERT INTO quotes (id, holder_id, created_by, product_code, rule_id, inputs, breakdown, net_premium, tax, total_premium, risk_score, referral_reasons, status, valid_until, created_at) VALUES
('QTE-1001','u-nadia','u-tomas','motor','rr-motor-1','{"sum_insured":"24000","age":34,"region":"urban","prior_claims":0,"addons":["glass","theft"]}','{"lines":[{"label":"Base premium","detail":"24000.00 × 0.030","amount":"720.00"},{"label":"Age factor","detail":"age 34 × 1.00","amount":"0.00"},{"label":"Region factor","detail":"urban × 1.15","amount":"108.00"},{"label":"Claims history","detail":"0 prior × 1.00","amount":"0.00"},{"label":"Add-on: glass","detail":"0.05 of adjusted","amount":"41.40"},{"label":"Add-on: theft","detail":"0.12 of adjusted","amount":"99.36"}],"net":"968.76","tax":"77.50","total":"1046.26"}',968.76,77.50,1046.26,10,'{}','accepted',current_date - 205 + 30, now() - interval '205 days'),
('QTE-1002','u-nadia','u-tomas','home','rr-home-1','{"sum_insured":"350000","age":34,"region":"suburban","prior_claims":0,"addons":["water_damage"]}','{"lines":[{"label":"Base premium","detail":"350000.00 × 0.0025","amount":"875.00"},{"label":"Age factor","detail":"age 34 × 1.00","amount":"0.00"},{"label":"Region factor","detail":"suburban × 1.00","amount":"0.00"},{"label":"Claims history","detail":"0 prior × 1.00","amount":"0.00"},{"label":"Add-on: water damage","detail":"0.25 of adjusted","amount":"218.75"}],"net":"1093.75","tax":"54.69","total":"1148.44"}',1093.75,54.69,1148.44,0,'{}','accepted',current_date - 335 + 30, now() - interval '335 days'),
('QTE-1003','u-ben','u-tomas','motor','rr-motor-1','{"sum_insured":"18000","age":22,"region":"suburban","prior_claims":1,"addons":["glass"]}','{"lines":[{"label":"Base premium","detail":"18000.00 × 0.030","amount":"540.00"},{"label":"Age factor","detail":"age 22 × 1.45","amount":"243.00"},{"label":"Region factor","detail":"suburban × 1.00","amount":"0.00"},{"label":"Claims history","detail":"1 prior × 1.15","amount":"117.45"},{"label":"Add-on: glass","detail":"0.05 of adjusted","amount":"45.02"}],"net":"945.47","tax":"75.64","total":"1021.11"}',945.47,75.64,1021.11,50,'{}','accepted',current_date - 125 + 30, now() - interval '125 days'),
('QTE-1004','u-ben','u-ben','travel','rr-travel-1','{"sum_insured":"50000","age":41,"region":"europe","prior_claims":0,"addons":["baggage"]}','{"lines":[{"label":"Base premium","detail":"50000.00 × 0.012","amount":"600.00"},{"label":"Age factor","detail":"age 41 × 1.30","amount":"180.00"},{"label":"Region factor","detail":"europe × 1.00","amount":"0.00"},{"label":"Claims history","detail":"0 prior × 1.00","amount":"0.00"},{"label":"Add-on: baggage","detail":"0.15 of adjusted","amount":"117.00"}],"net":"897.00","tax":"0.00","total":"897.00"}',897.00,0.00,897.00,10,'{}','accepted',current_date - 22 + 30, now() - interval '22 days'),
('QTE-1005','u-chloe','u-tomas','motor','rr-motor-1','{"sum_insured":"30000","age":23,"region":"urban","prior_claims":1,"addons":["theft"]}','{"lines":[{"label":"Base premium","detail":"30000.00 × 0.030","amount":"900.00"},{"label":"Age factor","detail":"age 23 × 1.45","amount":"405.00"},{"label":"Region factor","detail":"urban × 1.15","amount":"195.75"},{"label":"Claims history","detail":"1 prior × 1.15","amount":"225.11"},{"label":"Add-on: theft","detail":"0.12 of adjusted","amount":"207.10"}],"net":"1932.96","tax":"154.64","total":"2087.60"}',1932.96,154.64,2087.60,60,'{"Risk score 60 at or above 60"}','referred',current_date - 1 + 30, now() - interval '1 days'),
('QTE-1006','u-nadia','u-tomas','travel','rr-travel-1','{"sum_insured":"20000","age":34,"region":"worldwide","prior_claims":0,"addons":["cancellation"]}','{"lines":[{"label":"Base premium","detail":"20000.00 × 0.012","amount":"240.00"},{"label":"Age factor","detail":"age 34 × 1.00","amount":"0.00"},{"label":"Region factor","detail":"worldwide × 1.60","amount":"144.00"},{"label":"Claims history","detail":"0 prior × 1.00","amount":"0.00"},{"label":"Add-on: cancellation","detail":"0.30 of adjusted","amount":"115.20"}],"net":"499.20","tax":"0.00","total":"499.20"}',499.20,0.00,499.20,10,'{}','quoted',current_date - 2 + 30, now() - interval '2 days')
;
SELECT setval('quote_seq', 1006);

-- Policies. POL-2026-0003 carries a wrong stored premium (912.40 instead of 945.47) for the integrity check to find.
INSERT INTO policies (id, holder_id, agent_id, product_code, quote_id, rule_id, inputs, sum_insured, annual_premium, effective_date, expiry_date, issued_at)
SELECT id, holder, 'u-tomas', p, q, r, i::jsonb, si, prem, current_date - off, (current_date - off + interval '12 months' - interval '1 day')::date, now() - (off || ' days')::interval
FROM (VALUES
 ('POL-2026-0001','u-nadia','motor','QTE-1001','rr-motor-1','{"sum_insured":"24000","age":34,"region":"urban","prior_claims":0,"addons":["glass","theft"]}',24000,968.76,200),
 ('POL-2026-0002','u-nadia','home','QTE-1002','rr-home-1','{"sum_insured":"350000","age":34,"region":"suburban","prior_claims":0,"addons":["water_damage"]}',350000,1093.75,330),
 ('POL-2026-0003','u-ben','motor','QTE-1003','rr-motor-1','{"sum_insured":"18000","age":22,"region":"suburban","prior_claims":1,"addons":["glass"]}',18000,912.40,120),
 ('POL-2026-0004','u-ben','travel','QTE-1004','rr-travel-1','{"sum_insured":"50000","age":41,"region":"europe","prior_claims":0,"addons":["baggage"]}',50000,897.00,20)
) v(id, holder, p, q, r, i, si, prem, off);
SELECT setval('policy_seq', 4);

INSERT INTO policy_coverages (policy_id, coverage_code, limit_amount, deductible) VALUES
 ('POL-2026-0001','collision',24000,500), ('POL-2026-0001','glass',2000,100), ('POL-2026-0001','theft',24000,1000),
 ('POL-2026-0002','fire',350000,1000), ('POL-2026-0002','water_damage',25000,750),
 ('POL-2026-0003','collision',18000,500), ('POL-2026-0003','glass',2000,100),
 ('POL-2026-0004','medical',50000,100), ('POL-2026-0004','baggage',3000,50);

INSERT INTO premium_payments (id, idempotency_key, quote_id, policy_id, kind, amount, provider_ref, status, created_at) VALUES
 ('PAY-00001','seed-pay-1','QTE-1001','POL-2026-0001','premium',1046.26,'sbx_ch_7Hq2a','succeeded', now() - interval '200 days'),
 ('PAY-00002','seed-pay-2','QTE-1002','POL-2026-0002','premium',1148.44,'sbx_ch_9Ka1m','succeeded', now() - interval '330 days'),
 ('PAY-00003','seed-pay-3','QTE-1003','POL-2026-0003','premium',1021.11,'sbx_ch_3Lp8x','succeeded', now() - interval '120 days'),
 ('PAY-00004','seed-pay-4','QTE-1004','POL-2026-0004','premium',897.00,'sbx_ch_5Rt0c','succeeded', now() - interval '20 days');
SELECT setval('payment_seq', 4);

-- Claims history.
INSERT INTO claims (id, policy_id, holder_id, coverage_code, loss_date, cause, description, amount_claimed, status, eligibility,
                    assigned_officer, assessed_amount, payable_amount, assessment_note, first_approver, decided_by, decision_reason, decided_at, version, created_at)
SELECT id, pol, holder, cov, current_date - loss, cause, descr, amt, st, '{"eligible": true, "checks": []}'::jsonb,
       officer, assessed, pay, anote, first_app, decider, reason,
       CASE WHEN dec IS NULL THEN NULL ELSE now() - (dec || ' days')::interval END, ver, now() - (made || ' days')::interval
FROM (VALUES
 ('CLM-2026-0001','POL-2026-0002','u-nadia','water_damage',300,'burst_pipe','Pipe burst under the kitchen sink, floor and cabinets damaged.',5200.00,'settled','u-ravi',5000.00,4250.00,'Contractor quote verified.',NULL,'u-ravi','Covered escape of water.','290',3,'298'),
 ('CLM-2026-0002','POL-2026-0001','u-nadia','collision',150,'collision','Rear-ended at a junction; bumper and boot lid damaged.',3200.00,'settled','u-sofia',3000.00,2500.00,'Garage estimate accepted, labour trimmed.',NULL,'u-sofia','Third party at fault, covered.','141',3,'148'),
 ('CLM-2026-0003','POL-2026-0001','u-nadia','glass',90,'glass_breakage','Stone chip spread across the windscreen on the motorway.',640.00,'settled','u-ravi',600.00,500.00,'Standard replacement price.',NULL,'u-ravi','Covered.','86',3,'89'),
 ('CLM-2026-0004','POL-2026-0001','u-nadia','collision',60,'collision','Scraped a bollard in a car park.',2900.00,'rejected','u-sofia',NULL,NULL,NULL,NULL,'u-sofia','Photos show older, rusted damage not consistent with the reported event.','52',2,'58'),
 ('CLM-2026-0005','POL-2026-0003','u-ben','collision',45,'collision','Side swipe while parked, driver door dented.',2400.00,'rejected','u-ravi',NULL,NULL,NULL,NULL,'u-ravi','Damage predates the policy start according to the repair history.','5',2,'40'),
 ('CLM-2026-0006','POL-2026-0003','u-ben','glass',30,'glass_breakage','Windscreen cracked by hail.',1900.00,'approved','u-sofia',1850.00,1750.00,'Glass specialist invoice.',NULL,'u-sofia','Covered glass loss.','12',2,'28'),
 ('CLM-2026-0007','POL-2026-0002','u-nadia','fire',60,'fire','Kitchen fire spread to the dining room; smoke damage throughout.',42000.00,'awaiting_cosign','u-ravi',40000.00,39000.00,'Loss adjuster report attached; contents excluded.','u-ravi',NULL,NULL,NULL,2,'55'),
 ('CLM-2026-0008','POL-2026-0002','u-nadia','water_damage',25,'storm','Storm drove water through the roof into the bedroom ceiling.',8400.00,'under_review','u-ravi',NULL,NULL,NULL,NULL,NULL,NULL,NULL,1,'20'),
 ('CLM-2026-0009','POL-2026-0004','u-ben','baggage',10,'lost_baggage','Checked suitcase never arrived in Lisbon.',1450.00,'incomplete','u-sofia',NULL,NULL,NULL,NULL,NULL,NULL,NULL,1,'8')
) v(id, pol, holder, cov, loss, cause, descr, amt, st, officer, assessed, pay, anote, first_app, decider, reason, dec, ver, made);
SELECT setval('claim_seq', 9);

-- Evidence (small text files standing in for scans).
INSERT INTO documents (claim_id, doc_type, filename, mime, size_bytes, sha256, content, uploaded_by, created_at)
SELECT c, t, f, 'text/plain', length(x), encode(sha256(x), 'hex'), x, u, now() - (d || ' days')::interval
FROM (VALUES
 ('CLM-2026-0001','photo','kitchen-floor.txt','u-nadia','Photo: swollen floor boards and cabinet base, kitchen.','298'),
 ('CLM-2026-0001','repair_estimate','plumber-quote.txt','u-nadia','Estimate: replace 6m2 flooring and two cabinet carcasses, 5,200.00.','298'),
 ('CLM-2026-0002','photo','bumper.txt','u-nadia','Photo: rear bumper cracked, boot lid misaligned.','148'),
 ('CLM-2026-0002','repair_estimate','garage-estimate.txt','u-nadia','Estimate: bumper, boot lid, paint and labour, 3,200.00.','148'),
 ('CLM-2026-0003','photo','windscreen.txt','u-nadia','Photo: crack across driver side of windscreen.','89'),
 ('CLM-2026-0004','photo','bollard-scrape.txt','u-nadia','Photo: scrape and rust along the nearside sill.','58'),
 ('CLM-2026-0004','repair_estimate','sill-estimate.txt','u-nadia','Estimate: sill repair and paint, 2,900.00.','58'),
 ('CLM-2026-0005','photo','door-dent.txt','u-ben','Photo: dent in the driver door.','40'),
 ('CLM-2026-0005','repair_estimate','door-estimate.txt','u-ben','Estimate: door skin and paint, 2,400.00.','40'),
 ('CLM-2026-0006','photo','hail-crack.txt','u-ben','Photo: hail crack across the windscreen.','28'),
 ('CLM-2026-0007','photo','fire-dining.txt','u-nadia','Photo: soot on dining room walls and ceiling.','55'),
 ('CLM-2026-0007','fire_report','fire-service.txt','u-nadia','Fire service incident report #FS-22841: kitchen fire, accidental.','55'),
 ('CLM-2026-0008','photo','ceiling.txt','u-nadia','Photo: stained and sagging bedroom ceiling.','20'),
 ('CLM-2026-0008','repair_estimate','roofer.txt','u-nadia','Estimate: roof flashing and ceiling replacement, 8,400.00.','20'),
 ('CLM-2026-0009','receipt','suitcase-receipt.txt','u-ben','Receipt: suitcase and contents list, 1,450.00.','8')
) v(c, t, f, u, s, d)
CROSS JOIN LATERAL (SELECT convert_to(s, 'UTF8') AS x) b;

-- Paid settlements, plus one payout that timed out at the sandbox and waits for a retry.
INSERT INTO settlements (id, claim_id, idempotency_key, amount, status, attempts, provider_ref, last_error, created_by, created_at, paid_at) VALUES
 ('STL-00001','CLM-2026-0001','seed-stl-1',4250.00,'succeeded',1,'sbx_po_A11','', 'u-grace', now() - interval '288 days', now() - interval '288 days'),
 ('STL-00002','CLM-2026-0002','seed-stl-2',2500.00,'succeeded',1,'sbx_po_B22','', 'u-grace', now() - interval '139 days', now() - interval '139 days'),
 ('STL-00003','CLM-2026-0003','seed-stl-3',500.00,'succeeded',1,'sbx_po_C33','', 'u-grace', now() - interval '85 days', now() - interval '85 days'),
 ('STL-00004','CLM-2026-0006','seed-stl-4',1750.00,'failed',1,NULL,'Payout provider timed out', 'u-grace', now() - interval '10 days', NULL);
SELECT setval('settlement_seq', 4);

INSERT INTO kyc_checks (user_id, result, reason, checked_at) VALUES
 ('u-nadia','verified','Document number format and checksum valid', now() - interval '335 days'),
 ('u-ben','verified','Document number format and checksum valid', now() - interval '125 days');

INSERT INTO notifications (user_id, channel, subject, body, created_at) VALUES
 ('u-ben','email','Claim CLM-2026-0005 decision','Your claim was not approved. You can appeal within 30 days.', now() - interval '5 days'),
 ('u-ben','sms','Documents needed','CLM-2026-0009 needs: airline_report', now() - interval '8 days'),
 ('u-nadia','email','Claim CLM-2026-0008 received','We have your claim and assigned it to a claims officer.', now() - interval '20 days');

-- History for the seeded claims, rebuilt from their own dates.
INSERT INTO audit_log (entity, entity_id, action, actor, detail, at)
SELECT 'claim', id, 'submitted', holder_id, jsonb_build_object('amount', amount_claimed, 'assigned_to', assigned_officer), created_at FROM claims
UNION ALL SELECT 'claim', id, 'complete', holder_id, '{}', created_at + interval '1 day' FROM claims WHERE status <> 'incomplete'
UNION ALL SELECT 'claim', id, 'assessed', assigned_officer, jsonb_build_object('payable', payable_amount), COALESCE(decided_at, now() - interval '4 days') - interval '1 day' FROM claims WHERE assessed_amount IS NOT NULL
UNION ALL SELECT 'claim', id, status, decided_by, '{}', decided_at FROM claims WHERE decided_at IS NOT NULL AND status IN ('approved','rejected')
UNION ALL SELECT 'claim', id, 'approved', decided_by, '{}', decided_at FROM claims WHERE status = 'settled'
UNION ALL SELECT 'claim', c.id, 'settled', s.created_by, jsonb_build_object('settlement', s.id), s.paid_at FROM claims c JOIN settlements s ON s.claim_id = c.id WHERE s.status = 'succeeded'
ORDER BY 6;

INSERT INTO audit_log (entity, entity_id, action, actor, detail, at) VALUES
 ('rating_rule','rr-motor-2','proposed','u-admin','{"version": 2}', now() - interval '1 day'),
 ('quote','QTE-1005','referred','u-tomas','{"risk_score": 60}', now() - interval '1 day'),
 ('claim','CLM-2026-0007','first_approval','u-ravi','{"payable": "39000.00"}', now() - interval '3 days'),
 ('settlement','STL-00004','payout_failed','u-grace','{"error": "Payout provider timed out"}', now() - interval '10 days');
