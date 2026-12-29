-- Agent Gateway V2: durable reservations, deliberately isolated from legacy
-- frontier_nonces and any public Data API schema. Run once as a database admin.
BEGIN;
CREATE ROLE agent_gateway_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE agent_gateway_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA agent_gateway_private AUTHORIZATION agent_gateway_owner;
REVOKE ALL ON SCHEMA agent_gateway_private FROM PUBLIC;
GRANT USAGE ON SCHEMA agent_gateway_private TO agent_gateway_runtime;

CREATE TABLE agent_gateway_private.reservations (
  tenant text COLLATE "C" NOT NULL CHECK (tenant ~ '^[A-Za-z0-9_-]{1,80}$'),
  actor text COLLATE "C" NOT NULL CHECK (actor ~ '^[A-Za-z0-9_-]{1,80}$'),
  idempotency_key text COLLATE "C" NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{8,128}$'),
  request_hash text COLLATE "C" NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  nonce text COLLATE "C" CHECK (nonce IS NULL OR nonce ~ '^[A-Za-z0-9_-]{8,128}$'),
  expires_at bigint,
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT agent_gateway_idempotency_pk PRIMARY KEY (tenant, actor, idempotency_key),
  CONSTRAINT agent_gateway_nonce_unique UNIQUE (tenant, nonce),
  CONSTRAINT agent_gateway_nonce_expiry_pair CHECK ((nonce IS NULL) = (expires_at IS NULL)),
  CONSTRAINT agent_gateway_expiry_range CHECK (expires_at IS NULL OR expires_at BETWEEN 1 AND 4102444800)
);
ALTER TABLE agent_gateway_private.reservations OWNER TO agent_gateway_owner;
ALTER TABLE agent_gateway_private.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_private.reservations FORCE ROW LEVEL SECURITY;
-- No application role has table access; only the isolated NOLOGIN owner can
-- run this limited function. FORCE RLS ensures even its owner uses policies.
CREATE POLICY gateway_owner_insert ON agent_gateway_private.reservations
  FOR INSERT TO agent_gateway_owner WITH CHECK (true);
CREATE POLICY gateway_owner_read ON agent_gateway_private.reservations
  FOR SELECT TO agent_gateway_owner USING (true);
REVOKE ALL ON TABLE agent_gateway_private.reservations FROM PUBLIC, agent_gateway_runtime;

-- One indivisible reserve operation, including both unique keys.
-- A conflicting call is never eligible for forwarding, even if the request
-- hash matches. No duplicate result cache or side-effect recovery is implied.
-- This is a private, least-privilege SECURITY DEFINER capability for a trusted
-- server role only. No caller can provide identity except authenticated server
-- middleware; no public or Supabase REST endpoint is granted here.
CREATE FUNCTION agent_gateway_private.reserve_action(
  p_tenant text, p_actor text, p_idempotency_key text, p_request_hash text,
  p_nonce text, p_expires_at bigint
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $reserve$
DECLARE
  v_now numeric := extract(epoch FROM clock_timestamp());
  v_inserted boolean := false;
  v_prior_hash text;
BEGIN
  IF p_tenant IS NULL OR p_tenant !~ '^[A-Za-z0-9_-]{1,80}$'
    OR p_actor IS NULL OR p_actor !~ '^[A-Za-z0-9_-]{1,80}$'
    OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9_-]{8,128}$'
    OR p_request_hash IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$'
    OR (p_nonce IS NULL) <> (p_expires_at IS NULL)
    OR (p_nonce IS NOT NULL AND p_nonce !~ '^[A-Za-z0-9_-]{8,128}$')
    OR (p_expires_at IS NOT NULL AND (p_expires_at < 1 OR p_expires_at > 4102444800))
  THEN
    RETURN 'INVALID_RESERVATION';
  END IF;

  -- DB clock is authoritative. The proxy already limits approval TTL to 120s;
  -- allow at most five seconds' clock skew on future expiry, never past expiry.
  IF p_expires_at IS NOT NULL THEN
    IF p_expires_at <= v_now THEN RETURN 'EXPIRED'; END IF;
    IF p_expires_at > v_now + 125 THEN RETURN 'INVALID_RESERVATION'; END IF;
  END IF;

  INSERT INTO agent_gateway_private.reservations
    (tenant, actor, idempotency_key, request_hash, nonce, expires_at)
  VALUES
    (p_tenant, p_actor, p_idempotency_key, p_request_hash, p_nonce, p_expires_at)
  ON CONFLICT DO NOTHING
  RETURNING true INTO v_inserted;

  IF v_inserted THEN
    -- A competing transaction might have delayed the unique constraint check.
    -- Reject an expiry reached during that wait; burn the reservation rather
    -- than deleting/reusing it. At-most-once dispatch favors safe failure.
    IF p_expires_at IS NOT NULL AND p_expires_at <= extract(epoch FROM clock_timestamp()) THEN
      RETURN 'EXPIRED';
    END IF;
    RETURN 'RESERVED';
  END IF;

  -- ON CONFLICT DO NOTHING may wait for a competing transaction. Under READ
  -- COMMITTED this volatile function's next SQL statement can see the winner.
  -- With a stronger isolation setting the transaction may fail; adapter denies.
  -- Only return an enum, never another actor's hash, payload or result.
  SELECT r.request_hash INTO v_prior_hash
  FROM agent_gateway_private.reservations AS r
  WHERE r.tenant = p_tenant AND r.actor = p_actor
    AND r.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_prior_hash = p_request_hash THEN RETURN 'IDEMPOTENCY_REPLAY'; END IF;
    RETURN 'IDEMPOTENCY_CONFLICT';
  END IF;
  -- Nonce uniqueness is tenant-scoped (not actor-scoped), and nullable only
  -- for a reservation genuinely not carrying an approval nonce.
  IF p_nonce IS NOT NULL THEN RETURN 'REPLAY'; END IF;
  RETURN 'STORE_UNAVAILABLE';
END
$reserve$;

ALTER FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint)
  OWNER TO agent_gateway_owner;
REVOKE ALL ON FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint)
  TO agent_gateway_runtime;
COMMIT;
