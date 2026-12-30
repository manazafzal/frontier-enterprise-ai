-- Local synthetic gateway outcome journal, additive to agent-gateway.sql.
-- This migration does not release or retry any existing reservation.
BEGIN;
CREATE ROLE agent_gateway_receipt_worker
 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA agent_gateway_private TO agent_gateway_receipt_worker;

-- Provision public keys administratively. Private key material stays in the signer.
CREATE TABLE agent_gateway_private.outcome_keys (
 kid text PRIMARY KEY CHECK (kid ~ '^[0-9a-f]{64}$'),
 public_hex text NOT NULL CHECK (public_hex ~ '^[0-9a-f]{64}$'),
 valid_from timestamptz NOT NULL DEFAULT clock_timestamp(),
 retired_at timestamptz,
 revoked_at timestamptz,
 CHECK (kid = encode(sha256(decode(public_hex,'hex')),'hex')),
 CHECK (retired_at IS NULL OR retired_at >= valid_from),
 CHECK (revoked_at IS NULL OR revoked_at >= valid_from)
);
CREATE TABLE agent_gateway_private.outcome_operations (
 tenant text NOT NULL,
 actor text NOT NULL,
 idempotency_key text NOT NULL,
 request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9_.-]{1,128}$'),
 kid text NOT NULL REFERENCES agent_gateway_private.outcome_keys(kid),
 key_valid_from timestamptz NOT NULL,
 authorized_at timestamptz NOT NULL,
 PRIMARY KEY (tenant,actor,idempotency_key),
 FOREIGN KEY (tenant,actor,idempotency_key)
 REFERENCES agent_gateway_private.reservations(tenant,actor,idempotency_key)
);
CREATE TABLE agent_gateway_private.outcome_outbox (
 tenant text NOT NULL,
 actor text NOT NULL,
 idempotency_key text NOT NULL,
 kid text NOT NULL REFERENCES agent_gateway_private.outcome_keys(kid),
 outcome text NOT NULL CHECK (outcome IN ('RESULT_RECORDED','WITHHELD','OUTCOME_UNKNOWN')),
 result_hash text CHECK (result_hash ~ '^[0-9a-f]{64}$'),
 payload_text text NOT NULL CHECK (octet_length(payload_text) <= 4096),
 recorded_at timestamptz NOT NULL,
 fence bigint NOT NULL DEFAULT 0 CHECK (fence >= 0),
 lease_worker text,
 lease_until timestamptz,
 signature text CHECK (signature ~ '^[A-Za-z0-9_-]{86}$'),
 finalized_at timestamptz,
 PRIMARY KEY (tenant,actor,idempotency_key),
 FOREIGN KEY (tenant,actor,idempotency_key)
 REFERENCES agent_gateway_private.outcome_operations(tenant,actor,idempotency_key),
 CHECK ((outcome='RESULT_RECORDED')=(result_hash IS NOT NULL)),
 CHECK ((signature IS NULL)=(finalized_at IS NULL)),
 CHECK ((lease_worker IS NULL)=(lease_until IS NULL)),
 CHECK (signature IS NULL OR lease_worker IS NULL)
);
CREATE INDEX outcome_pending ON agent_gateway_private.outcome_outbox(kid,recorded_at)
 WHERE signature IS NULL;

ALTER TABLE agent_gateway_private.outcome_keys OWNER TO agent_gateway_owner;
ALTER TABLE agent_gateway_private.outcome_operations OWNER TO agent_gateway_owner;
ALTER TABLE agent_gateway_private.outcome_outbox OWNER TO agent_gateway_owner;
ALTER TABLE agent_gateway_private.outcome_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.outcome_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.outcome_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.outcome_operations FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.outcome_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.outcome_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY keys_owner_read ON agent_gateway_private.outcome_keys
 FOR SELECT TO agent_gateway_owner USING (true);
CREATE POLICY keys_owner_modify ON agent_gateway_private.outcome_keys
 FOR ALL TO agent_gateway_owner USING (true) WITH CHECK (true);
CREATE POLICY operations_owner_read ON agent_gateway_private.outcome_operations
 FOR SELECT TO agent_gateway_owner USING (true);
CREATE POLICY operations_owner_lock ON agent_gateway_private.outcome_operations
 FOR UPDATE TO agent_gateway_owner USING (true) WITH CHECK (false);
CREATE POLICY operations_owner_insert ON agent_gateway_private.outcome_operations
 FOR INSERT TO agent_gateway_owner WITH CHECK (true);
CREATE POLICY outbox_owner_read ON agent_gateway_private.outcome_outbox
 FOR SELECT TO agent_gateway_owner USING (true);
CREATE POLICY outbox_owner_insert ON agent_gateway_private.outcome_outbox
 FOR INSERT TO agent_gateway_owner WITH CHECK (true);
CREATE POLICY outbox_owner_update ON agent_gateway_private.outcome_outbox
 FOR UPDATE TO agent_gateway_owner USING (true) WITH CHECK (true);
REVOKE ALL ON agent_gateway_private.outcome_keys,agent_gateway_private.outcome_operations,
 agent_gateway_private.outcome_outbox FROM PUBLIC,agent_gateway_runtime,agent_gateway_receipt_worker;

-- Prevent overwriting the immutable payload or an already finalized receipt
-- even if an operator later changes the SECURITY DEFINER capability code.
CREATE FUNCTION agent_gateway_private.outcome_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_OP='DELETE' OR OLD.signature IS NOT NULL
 OR NEW.tenant IS DISTINCT FROM OLD.tenant OR NEW.actor IS DISTINCT FROM OLD.actor
 OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
 OR NEW.kid IS DISTINCT FROM OLD.kid OR NEW.outcome IS DISTINCT FROM OLD.outcome
 OR NEW.result_hash IS DISTINCT FROM OLD.result_hash OR NEW.payload_text IS DISTINCT FROM OLD.payload_text
 OR NEW.recorded_at IS DISTINCT FROM OLD.recorded_at OR NEW.fence<OLD.fence
 THEN RAISE EXCEPTION 'immutable outcome'; END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER immutable_outcome BEFORE UPDATE OR DELETE ON agent_gateway_private.outcome_outbox
 FOR EACH ROW EXECUTE FUNCTION agent_gateway_private.outcome_guard();
CREATE FUNCTION agent_gateway_private.operation_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN RAISE EXCEPTION 'immutable operation'; END $fn$;
CREATE TRIGGER immutable_operation BEFORE UPDATE OR DELETE ON agent_gateway_private.outcome_operations
 FOR EACH ROW EXECUTE FUNCTION agent_gateway_private.operation_guard();

-- The original durable uniqueness reservation and journal row commit together.
-- The action still must never be dispatched again after a lost acknowledgement.
CREATE FUNCTION agent_gateway_private.reserve_outcome(
 p_tenant text,p_actor text,p_key text,p_hash text,p_nonce text,p_expires bigint,p_action text,p_kid text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE reason text; keyrow agent_gateway_private.outcome_keys%ROWTYPE; stamp timestamptz;
BEGIN
 IF p_action IS NULL OR p_action !~ '^[A-Za-z0-9_.-]{1,128}$' THEN RETURN 'INVALID_RESERVATION'; END IF;
 SELECT * INTO keyrow FROM agent_gateway_private.outcome_keys AS k WHERE k.kid=p_kid FOR SHARE;
 stamp:=clock_timestamp();
 IF NOT FOUND OR keyrow.valid_from>stamp OR keyrow.retired_at IS NOT NULL OR keyrow.revoked_at IS NOT NULL
 THEN RETURN 'KEY_UNAVAILABLE'; END IF;
 reason:=agent_gateway_private.reserve_action(p_tenant,p_actor,p_key,p_hash,p_nonce,p_expires);
 IF reason='RESERVED' THEN
  INSERT INTO agent_gateway_private.outcome_operations
   (tenant,actor,idempotency_key,request_hash,action,kid,key_valid_from,authorized_at)
   VALUES (p_tenant,p_actor,p_key,p_hash,p_action,p_kid,keyrow.valid_from,stamp);
 END IF;
 RETURN reason;
END $fn$;

-- Stable operation identity; exact outcome replay is idempotent; incompatible
-- outcome or request is denied rather than rewriting the historical record.
-- A pending outbox row is also the committed outcome journal record.
CREATE FUNCTION agent_gateway_private.record_outcome(
 p_tenant text,p_actor text,p_key text,p_hash text,p_outcome text,p_result_hash text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE op agent_gateway_private.outcome_operations%ROWTYPE;
 old agent_gateway_private.outcome_outbox%ROWTYPE; stamp timestamptz; wire text;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('RESULT_RECORDED','WITHHELD','OUTCOME_UNKNOWN')
 OR (p_outcome='RESULT_RECORDED') IS DISTINCT FROM (p_result_hash IS NOT NULL)
 OR (p_result_hash IS NOT NULL AND p_result_hash !~ '^[0-9a-f]{64}$')
 THEN RETURN 'INVALID_OUTCOME'; END IF;
 SELECT * INTO op FROM agent_gateway_private.outcome_operations
  WHERE tenant=p_tenant AND actor=p_actor AND idempotency_key=p_key FOR UPDATE;
 IF NOT FOUND THEN RETURN 'MISSING_OPERATION'; END IF;
 IF op.request_hash IS DISTINCT FROM p_hash THEN RETURN 'IDEMPOTENCY_CONFLICT'; END IF;
 SELECT * INTO old FROM agent_gateway_private.outcome_outbox
  WHERE tenant=p_tenant AND actor=p_actor AND idempotency_key=p_key;
 IF FOUND THEN
  IF old.outcome IS DISTINCT FROM p_outcome OR old.result_hash IS DISTINCT FROM p_result_hash
  THEN RETURN 'OUTCOME_CONFLICT'; END IF;
  RETURN CASE WHEN old.signature IS NULL THEN 'PENDING' ELSE 'FINAL' END;
 END IF;
 stamp:=clock_timestamp();
 -- Explicit canonical frame: ordered scalar JSON, no whitespace, ASCII
 -- bounded identifiers/hashes and UTC timestamps; no client JSON accepted.
 wire:=format('{"action":%s,"actor":%s,"authorizedAt":%s,"idempotencyKey":%s,"keyValidFrom":%s,' ||
  '"kid":%s,"outcome":%s,"purpose":"gateway-outcome","recordedAt":%s,' ||
  '"requestHash":%s,"resultHash":%s,"tenant":%s,"v":2}',
  to_json(op.action),to_json(op.actor),
  to_json(to_char(op.authorized_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  to_json(op.idempotency_key),
  to_json(to_char(op.key_valid_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  to_json(op.kid),to_json(p_outcome),
  to_json(to_char(stamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  to_json(op.request_hash),COALESCE(to_json(p_result_hash)::text,'null'),to_json(op.tenant));
 INSERT INTO agent_gateway_private.outcome_outbox
 (tenant,actor,idempotency_key,kid,outcome,result_hash,payload_text,recorded_at)
 VALUES (op.tenant,op.actor,op.idempotency_key,op.kid,p_outcome,p_result_hash,wire,stamp);
 RETURN 'PENDING';
END $fn$;

-- No auto-retry/release logic. Recovery is only receipt issuance, never dispatch.
CREATE FUNCTION agent_gateway_private.read_outcome(
 p_tenant text,p_actor text,p_key text,p_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE op agent_gateway_private.outcome_operations%ROWTYPE;
 ob agent_gateway_private.outcome_outbox%ROWTYPE; k agent_gateway_private.outcome_keys%ROWTYPE;
BEGIN
 SELECT * INTO op FROM agent_gateway_private.outcome_operations
  WHERE tenant=p_tenant AND actor=p_actor AND idempotency_key=p_key;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','MISSING'); END IF;
 IF op.request_hash IS DISTINCT FROM p_hash THEN RETURN jsonb_build_object('status','IDEMPOTENCY_CONFLICT'); END IF;
 SELECT * INTO ob FROM agent_gateway_private.outcome_outbox
  WHERE tenant=p_tenant AND actor=p_actor AND idempotency_key=p_key;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','RECONCILING'); END IF;
 SELECT * INTO k FROM agent_gateway_private.outcome_keys WHERE kid=ob.kid;
 IF ob.signature IS NULL THEN
  RETURN jsonb_build_object('status',CASE WHEN k.revoked_at IS NULL THEN 'PENDING' ELSE 'KEY_REVOKED' END);
 END IF;
 RETURN jsonb_build_object('status','FINAL','payload',ob.payload_text,'signature',ob.signature,
  'kid',ob.kid,'publicHex',k.public_hex,'keyRevoked',k.revoked_at IS NOT NULL);
END $fn$;

-- Each claim advances DB fencing only for receipt issuance. Expired claims
-- never restore permission to execute or retry an underlying operation.
CREATE FUNCTION agent_gateway_private.claim_receipt(p_kid text,p_worker text,p_seconds integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE item agent_gateway_private.outcome_outbox%ROWTYPE; pub text;
BEGIN
 IF p_worker IS NULL OR p_worker !~ '^[A-Za-z0-9_-]{1,80}$'
 OR p_seconds IS NULL OR p_seconds<1 OR p_seconds>60 THEN RETURN NULL; END IF;
 SELECT public_hex INTO pub FROM agent_gateway_private.outcome_keys
  WHERE kid=p_kid AND valid_from<=clock_timestamp() AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO item FROM agent_gateway_private.outcome_outbox
  WHERE kid=p_kid AND signature IS NULL AND (lease_until IS NULL OR lease_until<=clock_timestamp())
  ORDER BY recorded_at,tenant,actor,idempotency_key FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE agent_gateway_private.outcome_outbox SET fence=fence+1,lease_worker=p_worker,
  lease_until=clock_timestamp()+make_interval(secs=>p_seconds)
  WHERE tenant=item.tenant AND actor=item.actor AND idempotency_key=item.idempotency_key
  RETURNING * INTO item;
 RETURN jsonb_build_object('tenant',item.tenant,'actor',item.actor,'idempotencyKey',item.idempotency_key,
  'kid',item.kid,'publicHex',pub,'payload',item.payload_text,'fence',item.fence::text);
END $fn$;

-- Finalization is a fenced, exact conditional update. Public-key verification
-- takes place in the restricted signer process; PostgreSQL enforces scope,
-- fencing, immutable exact bytes and canonical signature encoding bounds.
CREATE FUNCTION agent_gateway_private.finalize_receipt(
 p_tenant text,p_actor text,p_key text,p_kid text,p_worker text,p_fence bigint,p_digest text,p_signature text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE n integer;
BEGIN
 IF p_signature IS NULL OR p_signature !~ '^[A-Za-z0-9_-]{86}$' OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$'
 THEN RETURN false; END IF;
 -- Serialize key revocation with issuance: previously finalized evidence is retained.
 PERFORM 1 FROM agent_gateway_private.outcome_keys WHERE kid=p_kid AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE agent_gateway_private.outcome_outbox AS o SET signature=p_signature,finalized_at=clock_timestamp(),
  lease_worker=NULL,lease_until=NULL
 WHERE o.tenant=p_tenant AND o.actor=p_actor AND o.idempotency_key=p_key AND o.kid=p_kid
 AND o.lease_worker=p_worker AND o.fence=p_fence AND o.lease_until>clock_timestamp()
 AND o.signature IS NULL AND encode(sha256(convert_to(o.payload_text,'UTF8')),'hex')=p_digest
 AND EXISTS(SELECT 1 FROM agent_gateway_private.outcome_keys k WHERE k.kid=p_kid AND k.revoked_at IS NULL);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n=1;
END $fn$;

ALTER FUNCTION agent_gateway_private.reserve_outcome(text,text,text,text,text,bigint,text,text)
 OWNER TO agent_gateway_owner;
ALTER FUNCTION agent_gateway_private.record_outcome(text,text,text,text,text,text) OWNER TO agent_gateway_owner;
ALTER FUNCTION agent_gateway_private.read_outcome(text,text,text,text) OWNER TO agent_gateway_owner;
ALTER FUNCTION agent_gateway_private.claim_receipt(text,text,integer) OWNER TO agent_gateway_owner;
ALTER FUNCTION agent_gateway_private.finalize_receipt(text,text,text,text,text,bigint,text,text)
 OWNER TO agent_gateway_owner;
REVOKE ALL ON FUNCTION agent_gateway_private.reserve_outcome(text,text,text,text,text,bigint,text,text),
 agent_gateway_private.record_outcome(text,text,text,text,text,text),
 agent_gateway_private.read_outcome(text,text,text,text),
 agent_gateway_private.claim_receipt(text,text,integer),
 agent_gateway_private.finalize_receipt(text,text,text,text,text,bigint,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agent_gateway_private.reserve_outcome(text,text,text,text,text,bigint,text,text),
 agent_gateway_private.record_outcome(text,text,text,text,text,text),
 agent_gateway_private.read_outcome(text,text,text,text) TO agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION agent_gateway_private.claim_receipt(text,text,integer),
 agent_gateway_private.finalize_receipt(text,text,text,text,text,bigint,text,text) TO agent_gateway_receipt_worker;
COMMIT;
