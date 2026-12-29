-- Local disposable research database. Never run against a hosted or customer DB.
BEGIN;
CREATE ROLE decision_register_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE decision_register_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA decision_register_private AUTHORIZATION decision_register_owner;
REVOKE ALL ON SCHEMA decision_register_private FROM PUBLIC;
GRANT USAGE ON SCHEMA decision_register_private TO decision_register_runtime;

CREATE TABLE decision_register_private.records (
  workspace text COLLATE "C" NOT NULL CHECK (workspace ~ '^[A-Za-z0-9_-]{1,40}$'),
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version BETWEEN 1 AND 100),
  head_hash text NOT NULL CHECK (head_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  PRIMARY KEY (workspace,id),
  CHECK (payload ?& ARRAY['workspace','id','version','headHash','state','authorId','caseId']),
  CHECK (payload->>'workspace'=workspace AND payload->>'id'=id::text
      AND payload->>'version'=version::text AND payload->>'headHash'=head_hash),
  CHECK (payload->>'state' IN ('DRAFT','HOLD','IN_REVIEW','APPROVED','PUBLISHED'))
);
CREATE TABLE decision_register_private.events (
  workspace text COLLATE "C" NOT NULL,
  record_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 100),
  event_hash text NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  previous_hash text CHECK (previous_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  PRIMARY KEY (workspace,record_id,sequence),
  UNIQUE (workspace,record_id,event_hash),
  FOREIGN KEY (workspace,record_id) REFERENCES decision_register_private.records(workspace,id),
  CHECK ((sequence=1 AND previous_hash IS NULL) OR (sequence>1 AND previous_hash IS NOT NULL)),
  CHECK (payload ?& ARRAY['workspace','recordId','sequence','hash','previousHash']),
  CHECK (payload->>'workspace'=workspace AND payload->>'recordId'=record_id::text
      AND payload->>'sequence'=sequence::text AND payload->>'hash'=event_hash
      AND (payload->>'previousHash') IS NOT DISTINCT FROM previous_hash)
);
CREATE TABLE decision_register_private.idempotency (
  workspace text COLLATE "C" NOT NULL,
  actor text COLLATE "C" NOT NULL CHECK (actor ~ '^[A-Za-z0-9_-]{1,40}$'),
  key text COLLATE "C" NOT NULL CHECK (key ~ '^[A-Za-z0-9_-]{16,128}$'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  record_id uuid NOT NULL,
  response jsonb NOT NULL CHECK (jsonb_typeof(response)='object'),
  PRIMARY KEY (workspace,actor,key),
  FOREIGN KEY (workspace,record_id) REFERENCES decision_register_private.records(workspace,id)
);

ALTER TABLE decision_register_private.records OWNER TO decision_register_owner;
ALTER TABLE decision_register_private.events OWNER TO decision_register_owner;
ALTER TABLE decision_register_private.idempotency OWNER TO decision_register_owner;
ALTER TABLE decision_register_private.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE decision_register_private.records FORCE ROW LEVEL SECURITY;
ALTER TABLE decision_register_private.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE decision_register_private.events FORCE ROW LEVEL SECURITY;
ALTER TABLE decision_register_private.idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE decision_register_private.idempotency FORCE ROW LEVEL SECURITY;

-- The private application role is not an end-user identity. Application middleware
-- sets these transaction-local values only after validating the bearer token.
-- This is defence-in-depth for the trusted loopback service, not production IAM.
CREATE POLICY records_scoped ON decision_register_private.records TO decision_register_runtime
  USING (workspace=current_setting('decision_register.workspace',true))
  WITH CHECK (workspace=current_setting('decision_register.workspace',true));
CREATE POLICY events_read ON decision_register_private.events FOR SELECT TO decision_register_runtime
  USING (workspace=current_setting('decision_register.workspace',true));
CREATE POLICY events_insert ON decision_register_private.events FOR INSERT TO decision_register_runtime
  WITH CHECK (workspace=current_setting('decision_register.workspace',true));
CREATE POLICY idem_read ON decision_register_private.idempotency FOR SELECT TO decision_register_runtime
  USING (workspace=current_setting('decision_register.workspace',true)
    AND actor=current_setting('decision_register.actor',true));
CREATE POLICY idem_insert ON decision_register_private.idempotency FOR INSERT TO decision_register_runtime
  WITH CHECK (workspace=current_setting('decision_register.workspace',true)
    AND actor=current_setting('decision_register.actor',true));

-- Physical append-only history and idempotency ledger. Privileged administrators
-- can still alter a database; an unanchored hash chain is not a signature.
CREATE FUNCTION decision_register_private.reject_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog
AS $$ BEGIN RAISE EXCEPTION 'append-only research ledger'; END; $$;
ALTER FUNCTION decision_register_private.reject_mutation() OWNER TO decision_register_owner;
REVOKE ALL ON FUNCTION decision_register_private.reject_mutation() FROM PUBLIC;
CREATE TRIGGER immutable_events BEFORE UPDATE OR DELETE ON decision_register_private.events
FOR EACH ROW EXECUTE FUNCTION decision_register_private.reject_mutation();
CREATE TRIGGER immutable_idempotency BEFORE UPDATE OR DELETE ON decision_register_private.idempotency
FOR EACH ROW EXECUTE FUNCTION decision_register_private.reject_mutation();

REVOKE ALL ON ALL TABLES IN SCHEMA decision_register_private FROM PUBLIC,decision_register_runtime;
GRANT SELECT,INSERT,UPDATE ON decision_register_private.records TO decision_register_runtime;
GRANT SELECT,INSERT ON decision_register_private.events TO decision_register_runtime;
GRANT SELECT,INSERT ON decision_register_private.idempotency TO decision_register_runtime;
COMMIT;
