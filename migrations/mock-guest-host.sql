-- Local-only review candidate. Hosted migration not authorized or tested.
BEGIN;
CREATE ROLE mock_guest_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE mock_guest_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE SCHEMA mock_guest_private AUTHORIZATION mock_guest_owner;
REVOKE ALL ON SCHEMA mock_guest_private FROM PUBLIC;
GRANT USAGE ON SCHEMA mock_guest_private TO mock_guest_runtime;
GRANT USAGE ON SCHEMA agent_gateway_private TO mock_guest_owner;
GRANT EXECUTE ON FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint) TO mock_guest_owner;
CREATE TABLE mock_guest_private.days(day date PRIMARY KEY,n integer NOT NULL CHECK(n BETWEEN 0 AND 100));
-- Lifetime retention budget: no automatic deletion/reset to regain capacity.
CREATE TABLE mock_guest_private.budget(singleton boolean PRIMARY KEY CHECK(singleton),
  n integer NOT NULL CHECK(n BETWEEN 0 AND 1000));
INSERT INTO mock_guest_private.budget VALUES(true,0);
CREATE TABLE mock_guest_private.runs(
  workflow_id text PRIMARY KEY CHECK(workflow_id ~ '^[a-f0-9]{64}$'),
  guest_id text NOT NULL CHECK(guest_id ~ '^[a-f0-9]{64}$'),
  scenario text NOT NULL CHECK(scenario IN ('inventory','quality','maintenance')),
  day date NOT NULL,
  UNIQUE(guest_id,scenario)
);
CREATE TABLE mock_guest_private.events(
  workflow_id text REFERENCES mock_guest_private.runs(workflow_id),
  seq integer CHECK(seq BETWEEN 0 AND 5),
  body jsonb NOT NULL CHECK(octet_length(body::text)<=16384),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(workflow_id,seq)
);
ALTER TABLE mock_guest_private.days OWNER TO mock_guest_owner;
ALTER TABLE mock_guest_private.budget OWNER TO mock_guest_owner;
ALTER TABLE mock_guest_private.runs OWNER TO mock_guest_owner;
ALTER TABLE mock_guest_private.events OWNER TO mock_guest_owner;
REVOKE ALL ON ALL TABLES IN SCHEMA mock_guest_private FROM PUBLIC,mock_guest_runtime;
CREATE FUNCTION mock_guest_private.admit(g text,w text,s text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d date := (clock_timestamp() AT TIME ZONE 'UTC')::date; used integer; retained integer;
BEGIN
  IF g IS NULL OR g !~ '^[a-f0-9]{64}$' OR w IS NULL OR w !~ '^[a-f0-9]{64}$'
    OR s IS NULL OR s NOT IN ('inventory','quality','maintenance') THEN RETURN 'DENY'; END IF;
  SELECT n INTO retained FROM mock_guest_private.budget WHERE singleton=true FOR UPDATE;
  IF retained IS NULL THEN RETURN 'DENY'; END IF;
  IF EXISTS(SELECT 1 FROM mock_guest_private.runs WHERE workflow_id=w OR (guest_id=g AND scenario=s))
    THEN RETURN 'REPLAY'; END IF;
  IF retained>=1000 OR pg_database_size(current_database())>=157286400 THEN RETURN 'RETAINED_LIMIT'; END IF;
  INSERT INTO mock_guest_private.days(day,n) VALUES(d,0) ON CONFLICT DO NOTHING;
  SELECT n INTO used FROM mock_guest_private.days WHERE day=d FOR UPDATE;
  IF used>=100 THEN RETURN 'LIMIT'; END IF;
  INSERT INTO mock_guest_private.runs VALUES(w,g,s,d);
  UPDATE mock_guest_private.days SET n=n+1 WHERE day=d;
  UPDATE mock_guest_private.budget SET n=n+1 WHERE singleton=true;
  RETURN 'ADMITTED';
END $$;
CREATE FUNCTION mock_guest_private.reserve(g text,w text,k text,h text,n text,e bigint) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM mock_guest_private.runs WHERE workflow_id=w AND guest_id=g)
    OR k IS NULL OR k NOT IN (w||'-read',w||'-commit') THEN RETURN 'INVALID_RESERVATION'; END IF;
  RETURN agent_gateway_private.reserve_action('mock_guest',g,k,h,n,e);
END $$;
CREATE FUNCTION mock_guest_private.append_event(g text,w text,i integer,b jsonb,h text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM mock_guest_private.runs WHERE workflow_id=w AND guest_id=g)
    OR b->>'workflowId' IS DISTINCT FROM w OR b->>'seq' IS DISTINCT FROM i::text THEN RETURN false; END IF;
  INSERT INTO mock_guest_private.events VALUES(w,i,b,h);
  RETURN true;
END $$;
CREATE FUNCTION mock_guest_private.read_events(g text,w text) RETURNS TABLE(body jsonb,digest text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT e.body,e.digest FROM mock_guest_private.events e
  JOIN mock_guest_private.runs r ON r.workflow_id=e.workflow_id WHERE r.workflow_id=w AND r.guest_id=g ORDER BY e.seq
$$;
ALTER FUNCTION mock_guest_private.admit(text,text,text) OWNER TO mock_guest_owner;
ALTER FUNCTION mock_guest_private.reserve(text,text,text,text,text,bigint) OWNER TO mock_guest_owner;
ALTER FUNCTION mock_guest_private.append_event(text,text,integer,jsonb,text) OWNER TO mock_guest_owner;
ALTER FUNCTION mock_guest_private.read_events(text,text) OWNER TO mock_guest_owner;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mock_guest_private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mock_guest_private.admit(text,text,text) TO mock_guest_runtime;
GRANT EXECUTE ON FUNCTION mock_guest_private.reserve(text,text,text,text,text,bigint) TO mock_guest_runtime;
GRANT EXECUTE ON FUNCTION mock_guest_private.append_event(text,text,integer,jsonb,text) TO mock_guest_runtime;
GRANT EXECUTE ON FUNCTION mock_guest_private.read_events(text,text) TO mock_guest_runtime;
COMMIT;
