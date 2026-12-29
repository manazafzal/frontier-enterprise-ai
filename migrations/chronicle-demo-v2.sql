-- Phase 6 isolated synthetic corpus. NOT a production migration or customer data path.
-- This file is tested with standalone PostgreSQL, not applied to hosted Supabase.
BEGIN;
CREATE ROLE chronicle_demo_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE chronicle_demo_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE SCHEMA chronicle_demo_private AUTHORIZATION chronicle_demo_owner;
REVOKE ALL ON SCHEMA chronicle_demo_private FROM PUBLIC;
CREATE TABLE chronicle_demo_private.evidence (
  id text PRIMARY KEY, tenant text NOT NULL, groups text[] NOT NULL,
  topic text NOT NULL, body text NOT NULL, authority text NOT NULL CHECK (authority IN ('approved','draft')),
  valid_from date NOT NULL, valid_to date, known_from date NOT NULL, known_to date,
  source text NOT NULL, version text NOT NULL,
  CHECK (tenant IN ('demo','other')),
  CHECK (cardinality(groups) > 0 AND groups <@ ARRAY['public','leasing','compliance']::text[]),
  CHECK (valid_to IS NULL OR valid_from < valid_to),
  CHECK (known_to IS NULL OR known_from < known_to)
);
INSERT INTO chronicle_demo_private.evidence VALUES
  ('public-inquiry','demo',ARRAY['public'],'inquiry','The fictional property office accepts commercial leasing inquiries through the public contact desk.','approved','2025-01-01',NULL,'2025-01-01',NULL,'BUNDLED FIXTURE','public-inquiry'),
  ('oaic-app-1-adm','demo',ARRAY['public'],'app-1-transparency','OAIC guidance paraphrase: from 10 December 2026, covered entities must disclose categories of personal information and significant decisions made wholly by computers or directly and substantially informed by computers in their privacy policy. This applies when personal information is used and individual rights or interests may be significantly affected.','approved','2026-12-10',NULL,'2026-12-10',NULL,'https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information','oaic-app-1-adm'),
  ('lease-check','demo',ARRAY['leasing'],'lease-check','Commercial lease evidence checklist requires the signed lease and any executed amendment.','approved','2026-01-01',NULL,'2026-01-01',NULL,'BUNDLED FIXTURE','lease-check'),
  ('aml-file-review','demo',ARRAY['compliance'],'aml-file-review','Fictional AML onboarding file: compliance reviewer records verification and unresolved discrepancies.','approved','2026-07-01',NULL,'2026-07-01',NULL,'BUNDLED FIXTURE','aml-file-review'),
  ('supplier-review-a','demo',ARRAY['compliance'],'supplier-review','Supplier review interval is six months.','approved','2026-01-01',NULL,'2026-01-01',NULL,'BUNDLED FIXTURE','supplier-review-a'),
  ('supplier-review-b','demo',ARRAY['compliance'],'supplier-review','Supplier review interval is twelve months.','approved','2026-01-01',NULL,'2026-01-01',NULL,'BUNDLED FIXTURE','supplier-review-b'),
  ('travel-2025','demo',ARRAY['compliance'],'travel','Overnight hotel accommodation reimbursement cap is $220 per night.','approved','2025-01-01','2026-01-01','2025-01-01',NULL,'BUNDLED FIXTURE','travel-2025'),
  ('travel-2026-original','demo',ARRAY['compliance'],'travel','Overnight hotel accommodation reimbursement cap is $250 per night.','approved','2026-01-01',NULL,'2026-01-01','2026-05-01','BUNDLED FIXTURE','travel-2026-original'),
  ('travel-2026-corrected','demo',ARRAY['compliance'],'travel','Overnight hotel accommodation reimbursement cap is $240 per night.','approved','2026-01-01',NULL,'2026-05-01',NULL,'BUNDLED FIXTURE','travel-2026-corrected'),
  ('travel-draft','demo',ARRAY['compliance'],'travel','Overnight hotel accommodation reimbursement cap is $800 per night.','draft','2026-01-01',NULL,'2026-06-01',NULL,'BUNDLED FIXTURE','travel-draft'),
  ('purchase','demo',ARRAY['compliance'],'purchase','Purchasing procurement approval requires two finance reviewers for expenditures above $50,000.','approved','2025-01-01',NULL,'2025-01-01',NULL,'BUNDLED FIXTURE','purchase'),
  ('privacy','demo',ARRAY['compliance'],'privacy','Personal data breach notification must be reviewed by the privacy officer.','approved','2025-01-01',NULL,'2025-01-01',NULL,'BUNDLED FIXTURE','privacy'),
  ('other-travel','other',ARRAY['compliance'],'travel','Overnight hotel accommodation reimbursement cap is $999 per night.','approved','2025-01-01',NULL,'2025-01-01',NULL,'BUNDLED FIXTURE','other-travel'),
  ('retention','demo',ARRAY['compliance'],'retention','Signed contracts are retained for seven years.','approved','2025-01-01',NULL,'2025-01-01',NULL,'BUNDLED FIXTURE','retention');
ALTER TABLE chronicle_demo_private.evidence OWNER TO chronicle_demo_owner;
ALTER TABLE chronicle_demo_private.evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE chronicle_demo_private.evidence FORCE ROW LEVEL SECURITY;
REVOKE ALL ON chronicle_demo_private.evidence FROM PUBLIC;
-- Definer owner is a dedicated NOLOGIN, NOBYPASSRLS role. It may read only
-- this small synthetic table; FORCE RLS prevents general owner bypass.
CREATE POLICY chronicle_demo_read ON chronicle_demo_private.evidence
  FOR SELECT TO chronicle_demo_owner USING (tenant = 'demo' AND authority = 'approved');
CREATE INDEX chronicle_demo_window ON chronicle_demo_private.evidence (tenant,authority,valid_from,known_from);
-- Only scoped rows leave the database, no caller tenant, group claims, query
-- text, or old pgvector feature-hash values. The public API wrapper is INVOKER;
-- the narrow definer function lives in a non-exposed private schema.
CREATE FUNCTION chronicle_demo_private.fetch(p_role text, p_valid_at date, p_known_at date)
RETURNS TABLE(id text, tenant text, groups text[], topic text, text text, authority text,
  "validFrom" text, "validTo" text, "knownFrom" text, "knownTo" text, source text, version text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT e.id,e.tenant,e.groups,e.topic,e.body,e.authority,
   pg_catalog.to_char(e.valid_from,'YYYY-MM-DD'),pg_catalog.to_char(e.valid_to,'YYYY-MM-DD'),
   pg_catalog.to_char(e.known_from,'YYYY-MM-DD'),pg_catalog.to_char(e.known_to,'YYYY-MM-DD'),e.source,e.version
 FROM chronicle_demo_private.evidence AS e
 WHERE e.tenant='demo' AND e.authority='approved'
  AND p_role IN ('public','leasing','compliance')
  AND e.groups && CASE p_role
     WHEN 'public' THEN ARRAY['public']::text[]
     WHEN 'leasing' THEN ARRAY['public','leasing']::text[]
     WHEN 'compliance' THEN ARRAY['public','leasing','compliance']::text[]
     ELSE ARRAY[]::text[] END
  AND e.valid_from<=p_valid_at AND (e.valid_to IS NULL OR p_valid_at<e.valid_to)
  AND e.known_from<=p_known_at AND (e.known_to IS NULL OR p_known_at<e.known_to)
 ORDER BY e.id LIMIT 1001
$$;
ALTER FUNCTION chronicle_demo_private.fetch(text,date,date) OWNER TO chronicle_demo_owner;
REVOKE ALL ON FUNCTION chronicle_demo_private.fetch(text,date,date) FROM PUBLIC;
GRANT USAGE ON SCHEMA chronicle_demo_private TO chronicle_demo_runtime;
GRANT EXECUTE ON FUNCTION chronicle_demo_private.fetch(text,date,date) TO chronicle_demo_runtime;
CREATE FUNCTION public.frontier_chronicle_demo_v2_fetch(p_role text, p_valid_at date, p_known_at date)
RETURNS TABLE(id text, tenant text, groups text[], topic text, text text, authority text,
  "validFrom" text, "validTo" text, "knownFrom" text, "knownTo" text, source text, version text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT * FROM chronicle_demo_private.fetch(p_role,p_valid_at,p_known_at)
$$;
REVOKE ALL ON FUNCTION public.frontier_chronicle_demo_v2_fetch(text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.frontier_chronicle_demo_v2_fetch(text,date,date) TO chronicle_demo_runtime;
-- PostgREST bridge uses its authenticated server-only service credential; grant
-- only this bounded fixture RPC in the new schema, never table SELECT. Clients
-- select fictional demo roles; the bridge, NOT an authenticated user role,
-- invokes the RPC. Existing Supabase objects are untouched.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT USAGE ON SCHEMA chronicle_demo_private TO service_role;
    REVOKE ALL ON chronicle_demo_private.evidence FROM service_role;
    GRANT EXECUTE ON FUNCTION chronicle_demo_private.fetch(text,date,date) TO service_role;
    GRANT EXECUTE ON FUNCTION public.frontier_chronicle_demo_v2_fetch(text,date,date) TO service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON FUNCTION public.frontier_chronicle_demo_v2_fetch(text,date,date) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON FUNCTION public.frontier_chronicle_demo_v2_fetch(text,date,date) FROM authenticated;
  END IF;
END;
$$;
COMMIT;
