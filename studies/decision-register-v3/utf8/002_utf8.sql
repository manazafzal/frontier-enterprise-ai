BEGIN;
-- Expand-only. Historical manifest text/hash and UTF-16 offsets are unchanged.
CREATE TABLE portfolio_v3_register.canonical_spans(
 case_id text NOT NULL, source_version integer NOT NULL, manifest_sha256 text NOT NULL,
 doc_sha256 text NOT NULL CHECK(doc_sha256 ~ '^[0-9a-f]{64}$'),
 facts jsonb NOT NULL CHECK(jsonb_typeof(facts)='object'),
 PRIMARY KEY(case_id,source_version),
 FOREIGN KEY(case_id,source_version,manifest_sha256)
 REFERENCES portfolio_v3_register.candidates(case_id,source_version,manifest_sha256)
);
ALTER TABLE portfolio_v3_register.canonical_spans ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_v3_register.canonical_spans FORCE ROW LEVEL SECURITY;
DO $$BEGIN EXECUTE format('CREATE POLICY owner_all ON portfolio_v3_register.canonical_spans FOR ALL TO %I USING(true) WITH CHECK(true)',current_user); END$$;
REVOKE ALL ON portfolio_v3_register.canonical_spans FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER canonical_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON portfolio_v3_register.canonical_spans
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();

CREATE FUNCTION portfolio_v3_register.derive_utf8(p_manifest text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE d jsonb:=p_manifest::jsonb; t text:=d#>>'{document,text}';
 out_facts jsonb:='{}'; field text; fact jsonb; span jsonb; q text;
 wanted_start integer; wanted_end integer; i integer; n16 integer; n8 integer;
 bstart integer; bend integer; ch text; width integer; doc_hash text;
BEGIN
 IF t IS NULL OR octet_length(t)>16384 THEN RAISE EXCEPTION 'bounded document required'; END IF;
 doc_hash:=encode(sha256(convert_to(t,'UTF8')),'hex');
 IF doc_hash IS DISTINCT FROM d#>>'{document,sha256}' THEN RAISE EXCEPTION 'document hash mismatch'; END IF;
 FOR field,fact IN SELECT * FROM jsonb_each(d->'facts') LOOP
  IF fact#>>'{source_doc,sha256}' IS DISTINCT FROM doc_hash THEN RAISE EXCEPTION 'fact source mismatch'; END IF;
  span:=fact->'text_span';
  IF span='null'::jsonb THEN out_facts:=out_facts||jsonb_build_object(field,NULL); CONTINUE; END IF;
  wanted_start:=(span->>'start')::integer; wanted_end:=(span->>'end')::integer; q:=span->>'text';
  IF wanted_start IS NULL OR wanted_end IS NULL OR wanted_start<0 OR wanted_end<=wanted_start
   OR q IS NULL THEN RAISE EXCEPTION 'invalid legacy span'; END IF;
  n16:=0;n8:=0;bstart:=NULL;bend:=NULL;
  FOR i IN 1..char_length(t)+1 LOOP
   IF n16=wanted_start THEN bstart:=n8; END IF;
   IF n16=wanted_end THEN bend:=n8; EXIT; END IF;
   EXIT WHEN i>char_length(t);
   ch:=substr(t,i,1);width:=octet_length(ch);n8:=n8+width;n16:=n16+CASE WHEN width=4 THEN 2 ELSE 1 END;
  END LOOP;
  IF bstart IS NULL OR bend IS NULL OR convert_from(substring(convert_to(t,'UTF8') from bstart+1 for bend-bstart),'UTF8')<>q
   THEN RAISE EXCEPTION 'quote or boundary mismatch'; END IF;
  out_facts:=out_facts||jsonb_build_object(field,jsonb_build_object('byte_start',bstart,'byte_end',bend,
   'offset_encoding','UTF-8','end_exclusive',true));
 END LOOP;
 RETURN jsonb_build_object('doc_sha256',doc_hash,'facts',out_facts);
END$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.derive_utf8(text) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION portfolio_v3_register.capture_utf8() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE derived jsonb;
BEGIN
 derived:=portfolio_v3_register.derive_utf8(NEW.manifest_text);
 INSERT INTO portfolio_v3_register.canonical_spans VALUES(NEW.case_id,NEW.source_version,NEW.manifest_sha256,
  derived->>'doc_sha256',derived->'facts');
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.capture_utf8() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER candidates_capture_utf8 AFTER INSERT ON portfolio_v3_register.candidates
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.capture_utf8();
-- Bound initial migration; abort on over-limit, never partially report verified.
LOCK TABLE portfolio_v3_register.candidates IN SHARE ROW EXCLUSIVE MODE;
DO $$DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM portfolio_v3_register.candidates;
 IF n>1000 THEN RAISE EXCEPTION 'bounded migration limit 1000 exceeded'; END IF;
END$$;
INSERT INTO portfolio_v3_register.canonical_spans
SELECT c.case_id,c.source_version,c.manifest_sha256,d.v->>'doc_sha256',d.v->'facts'
FROM portfolio_v3_register.candidates c CROSS JOIN LATERAL
 (SELECT portfolio_v3_register.derive_utf8(c.manifest_text) v) d;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM portfolio_v3_register.candidates c
 LEFT JOIN portfolio_v3_register.canonical_spans s USING(case_id,source_version,manifest_sha256)
 WHERE s.doc_sha256 IS NULL OR jsonb_build_object('doc_sha256',s.doc_sha256,'facts',s.facts)
 IS DISTINCT FROM portfolio_v3_register.derive_utf8(c.manifest_text))
 OR (SELECT count(*) FROM portfolio_v3_register.candidateS)<>(SELECT count(*) FROM portfolio_v3_register.canonical_spans)
 THEN RAISE EXCEPTION 'canonical backfill coverage verification failed'; END IF;
END$$;
-- New fixed demo RPC; existing v3 endpoint remains unchanged.
CREATE FUNCTION public.register_v3_demo_utf8() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.register_v3_demo()||jsonb_build_object('canonicalOffsets',(
 SELECT jsonb_object_agg(c.manifest_sha256,jsonb_build_object('doc_sha256',s.doc_sha256,'facts',s.facts))
 FROM portfolio_v3_register.candidates c JOIN portfolio_v3_register.case_heads h
 USING(case_id,source_version,manifest_sha256) JOIN portfolio_v3_register.canonical_spans s
 USING(case_id,source_version,manifest_sha256)))
$$;
REVOKE ALL ON FUNCTION public.register_v3_demo_utf8() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_v3_demo_utf8() TO service_role;
COMMIT;
