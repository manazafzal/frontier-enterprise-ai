BEGIN;
CREATE SCHEMA portfolio_v3_register;
REVOKE ALL ON SCHEMA portfolio_v3_register FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE portfolio_v3_register.regulatory_anchors(
 anchor_id text NOT NULL, version integer NOT NULL CHECK(version>0),
 excerpt_text text NOT NULL CHECK(octet_length(excerpt_text) BETWEEN 1 AND 4096),
 excerpt_sha256 text NOT NULL CHECK(excerpt_sha256=encode(sha256(convert_to(excerpt_text,'UTF8')),'hex')),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 PRIMARY KEY(anchor_id,version)
);
CREATE TABLE portfolio_v3_register.candidates(
 case_id text NOT NULL CHECK(case_id ~ '^[a-z0-9-]{1,60}$'),
 source_version integer NOT NULL CHECK(source_version>0),
 manifest_text text NOT NULL CHECK(octet_length(manifest_text) BETWEEN 100 AND 65536),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256=encode(sha256(convert_to(manifest_text,'UTF8')),'hex')),
 CHECK(((manifest_text::jsonb->'document'->>'id')=case_id) IS TRUE),
 CHECK((((manifest_text::jsonb->'document'->>'version')::integer)=source_version) IS TRUE),
 CHECK(((manifest_text::jsonb->>'rule_version')='APP-1.7-1.9-evidence-v3') IS TRUE),
 PRIMARY KEY(case_id,source_version), UNIQUE(case_id,source_version,manifest_sha256)
);
CREATE TABLE portfolio_v3_register.model_experiments(
 run_id text PRIMARY KEY CHECK(run_id ~ '^[a-z0-9-]{1,60}$'),
 report_text text NOT NULL CHECK(octet_length(report_text) BETWEEN 1 AND 256000),
 report_sha256 text NOT NULL CHECK(report_sha256=encode(sha256(convert_to(report_text,'UTF8')),'hex')),
 raw_text text NOT NULL CHECK(octet_length(raw_text) BETWEEN 1 AND 256000),
 raw_sha256 text NOT NULL CHECK(raw_sha256=encode(sha256(convert_to(raw_text,'UTF8')),'hex')),
 rubric_text text NOT NULL CHECK(octet_length(rubric_text) BETWEEN 1 AND 256000),
 rubric_sha256 text NOT NULL CHECK(rubric_sha256=encode(sha256(convert_to(rubric_text,'UTF8')),'hex')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE portfolio_v3_register.case_heads(
 case_id text PRIMARY KEY, source_version integer NOT NULL, manifest_sha256 text NOT NULL,
 FOREIGN KEY(case_id,source_version,manifest_sha256)
 REFERENCES portfolio_v3_register.candidates(case_id,source_version,manifest_sha256)
);
-- No hosted users are seeded. The trusted administrator may assign workspace roles only
-- after actual authentication. Client-supplied role metadata never participates.
CREATE TABLE portfolio_v3_register.actors(
 user_id uuid PRIMARY KEY, workspace text NOT NULL CHECK(workspace ~ '^[a-z0-9-]{1,60}$'),
 role text NOT NULL CHECK(role IN ('author','reviewer'))
);
CREATE TABLE portfolio_v3_register.records(
 record_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace text NOT NULL,
 author_id uuid NOT NULL, case_id text NOT NULL, source_version integer NOT NULL,
 manifest_sha256 text NOT NULL, revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 reviewer_id uuid, confirmed_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
 status text NOT NULL CHECK(status IN ('HOLD','NOT_TRIGGERED','DISCLOSURE_REVIEW')),
 CHECK(reviewer_id IS NULL OR reviewer_id<>author_id),
 CHECK(status='HOLD' OR (reviewer_id IS NOT NULL AND cardinality(confirmed_fields)=6)),
 FOREIGN KEY(case_id,source_version,manifest_sha256)
 REFERENCES portfolio_v3_register.candidates(case_id,source_version,manifest_sha256),
 UNIQUE(workspace,author_id,case_id)
);
CREATE TABLE portfolio_v3_register.events(
 record_id uuid NOT NULL REFERENCES portfolio_v3_register.records(record_id),
 revision integer NOT NULL, kind text NOT NULL CHECK(kind IN ('CREATED','REFRESHED','REVIEWED')),
 actor_id uuid NOT NULL, source_version integer NOT NULL, manifest_sha256 text NOT NULL,
 status text NOT NULL CHECK(status IN ('HOLD','NOT_TRIGGERED','DISCLOSURE_REVIEW')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(record_id,revision)
);
CREATE INDEX register_records_workspace ON portfolio_v3_register.records(workspace,record_id);
CREATE FUNCTION portfolio_v3_register.immutable_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$BEGIN RAISE EXCEPTION 'immutable evidence entry'; END$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.immutable_entry() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER anchors_immutable BEFORE UPDATE OR DELETE ON portfolio_v3_register.regulatory_anchors
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER candidate_immutable BEFORE UPDATE OR DELETE ON portfolio_v3_register.candidates
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER model_experiments_immutable BEFORE UPDATE OR DELETE ON portfolio_v3_register.model_experiments
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER model_experiments_no_truncate BEFORE TRUNCATE ON portfolio_v3_register.model_experiments
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE FUNCTION portfolio_v3_register.monotonic_head() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.case_id<>OLD.case_id OR NEW.source_version<=OLD.source_version THEN
   RAISE EXCEPTION 'source revision must increase'; END IF;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.monotonic_head() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER heads_monotonic BEFORE UPDATE ON portfolio_v3_register.case_heads
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.monotonic_head();
CREATE TRIGGER heads_no_delete BEFORE DELETE ON portfolio_v3_register.case_heads
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER heads_no_truncate BEFORE TRUNCATE ON portfolio_v3_register.case_heads
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER events_immutable BEFORE UPDATE OR DELETE ON portfolio_v3_register.events
FOR EACH ROW EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER anchors_no_truncate BEFORE TRUNCATE ON portfolio_v3_register.regulatory_anchors
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER candidates_no_truncate BEFORE TRUNCATE ON portfolio_v3_register.candidates
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON portfolio_v3_register.events
FOR EACH STATEMENT EXECUTE FUNCTION portfolio_v3_register.immutable_entry();
-- Owner-only policies and closed private schema; even service_role gets no direct grants.
DO $$DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['regulatory_anchors','candidates','case_heads','actors','records','events','model_experiments'] LOOP
 EXECUTE format('ALTER TABLE portfolio_v3_register.%I ENABLE ROW LEVEL SECURITY',n);
 EXECUTE format('ALTER TABLE portfolio_v3_register.%I FORCE ROW LEVEL SECURITY',n);
 EXECUTE format('CREATE POLICY owner_all ON portfolio_v3_register.%I FOR ALL TO %I USING(true) WITH CHECK(true)',n,current_user);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA portfolio_v3_register FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION portfolio_v3_register.identity(p_role text DEFAULT NULL)
RETURNS portfolio_v3_register.actors LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a portfolio_v3_register.actors;
BEGIN
 SELECT * INTO a FROM portfolio_v3_register.actors WHERE user_id=auth.uid();
 IF NOT FOUND OR (p_role IS NOT NULL AND a.role<>p_role) THEN
   RAISE EXCEPTION 'REGISTER_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 RETURN a;
END$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.identity(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION portfolio_v3_register.view_record(p_record uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('recordId',r.record_id,'workspace',r.workspace,'author',r.author_id,
 'revision',r.revision,'sourceVersion',r.source_version,'manifestText',c.manifest_text,
 'manifestSha256',c.manifest_sha256,'activeHash',h.manifest_sha256,
 'status',CASE WHEN h.manifest_sha256<>r.manifest_sha256 THEN 'HOLD' ELSE r.status END,
 'reason',CASE WHEN h.manifest_sha256<>r.manifest_sha256 THEN 'STALE_SOURCE_REVISION'
               WHEN r.reviewer_id IS NULL THEN 'INDEPENDENT_CONFIRMATION_REQUIRED'
               WHEN r.status='HOLD' THEN 'UNRESOLVED_FACT' ELSE 'REVIEW_RECORDED' END,
 'confirmation',CASE WHEN r.reviewer_id IS NULL OR h.manifest_sha256<>r.manifest_sha256 THEN NULL
 ELSE jsonb_build_object('author',r.author_id,'reviewer',r.reviewer_id,'manifestSha256',r.manifest_sha256,
 'reviewKind','FICTIONAL_OPERATOR_REVIEW','fields',r.confirmed_fields) END,
 'history',(SELECT jsonb_agg(jsonb_build_object('revision',e.revision,'kind',e.kind,
 'actor',e.actor_id,'status',e.status,'manifestSha256',e.manifest_sha256,
 'sourceVersion',e.source_version,'createdAt',e.created_at) ORDER BY e.revision)
 FROM portfolio_v3_register.events e WHERE e.record_id=r.record_id),
 'scope','Fictional workflow review; no legal advice or actual adverse decision')
 FROM portfolio_v3_register.records r
 JOIN portfolio_v3_register.candidates c ON c.case_id=r.case_id
 AND c.source_version=r.source_version AND c.manifest_sha256=r.manifest_sha256
 JOIN portfolio_v3_register.case_heads h ON h.case_id=r.case_id
 JOIN portfolio_v3_register.events e ON e.record_id=r.record_id AND e.revision=r.revision
 AND e.source_version=r.source_version AND e.manifest_sha256=r.manifest_sha256 AND e.status=r.status
 WHERE r.record_id=p_record
$$;
REVOKE ALL ON FUNCTION portfolio_v3_register.view_record(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.register_v3_start(p_case_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a portfolio_v3_register.actors; h portfolio_v3_register.case_heads; r portfolio_v3_register.records;
BEGIN
 a:=portfolio_v3_register.identity('author');
 SELECT * INTO h FROM portfolio_v3_register.case_heads WHERE case_id=p_case_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'UNKNOWN_CASE' USING ERRCODE='22023'; END IF;
 INSERT INTO portfolio_v3_register.records(workspace,author_id,case_id,source_version,manifest_sha256,revision,status)
 VALUES(a.workspace,a.user_id,h.case_id,h.source_version,h.manifest_sha256,1,'HOLD')
 ON CONFLICT(workspace,author_id,case_id) DO NOTHING RETURNING * INTO r;
 IF FOUND THEN
  INSERT INTO portfolio_v3_register.events(record_id,revision,kind,actor_id,source_version,manifest_sha256,status)
  VALUES(r.record_id,r.revision,'CREATED',a.user_id,r.source_version,r.manifest_sha256,r.status);
 ELSE SELECT * INTO r FROM portfolio_v3_register.records WHERE workspace=a.workspace AND author_id=a.user_id AND case_id=h.case_id;
 END IF;
 RETURN portfolio_v3_register.view_record(r.record_id);
END$$;

CREATE FUNCTION public.register_v3_get(p_record_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a portfolio_v3_register.actors; r portfolio_v3_register.records;
BEGIN
 a:=portfolio_v3_register.identity(NULL);
 SELECT * INTO r FROM portfolio_v3_register.records WHERE record_id=p_record_id AND workspace=a.workspace
 AND (author_id=a.user_id OR a.role='reviewer');
 IF NOT FOUND THEN RAISE EXCEPTION 'REGISTER_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN portfolio_v3_register.view_record(r.record_id);
END$$;

CREATE FUNCTION public.register_v3_refresh(p_record_id uuid,p_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a portfolio_v3_register.actors; h portfolio_v3_register.case_heads; r portfolio_v3_register.records;
BEGIN
 a:=portfolio_v3_register.identity('author');
 SELECT * INTO r FROM portfolio_v3_register.records WHERE record_id=p_record_id AND workspace=a.workspace
 AND author_id=a.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REGISTER_FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'STALE_REVIEW' USING ERRCODE='40001'; END IF;
 SELECT * INTO h FROM portfolio_v3_register.case_heads WHERE case_id=r.case_id FOR SHARE;
 IF h.manifest_sha256=r.manifest_sha256 THEN RETURN portfolio_v3_register.view_record(r.record_id); END IF;
 UPDATE portfolio_v3_register.records SET source_version=h.source_version,manifest_sha256=h.manifest_sha256,
 revision=revision+1,reviewer_id=NULL,confirmed_fields=ARRAY[]::text[],status='HOLD'
 WHERE record_id=r.record_id RETURNING * INTO r;
 INSERT INTO portfolio_v3_register.events(record_id,revision,kind,actor_id,source_version,manifest_sha256,status)
 VALUES(r.record_id,r.revision,'REFRESHED',a.user_id,r.source_version,r.manifest_sha256,r.status);
 RETURN portfolio_v3_register.view_record(r.record_id);
END$$;

CREATE FUNCTION public.register_v3_confirm(p_record_id uuid,p_revision integer,p_manifest_sha256 text,p_fields text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a portfolio_v3_register.actors; h portfolio_v3_register.case_heads; r portfolio_v3_register.records;
 f jsonb; next_status text; expected text[]:=ARRAY['appEntity','arranged','date','personal','role','significant'];
BEGIN
 a:=portfolio_v3_register.identity('reviewer');
 SELECT * INTO r FROM portfolio_v3_register.records WHERE record_id=p_record_id AND workspace=a.workspace FOR UPDATE;
 IF NOT FOUND OR r.author_id=a.user_id THEN RAISE EXCEPTION 'REGISTER_FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF r.revision IS DISTINCT FROM p_revision OR r.manifest_sha256 IS DISTINCT FROM p_manifest_sha256 THEN
  RAISE EXCEPTION 'STALE_REVIEW' USING ERRCODE='40001'; END IF;
 SELECT * INTO h FROM portfolio_v3_register.case_heads WHERE case_id=r.case_id FOR SHARE;
 IF h.manifest_sha256<>r.manifest_sha256 THEN RAISE EXCEPTION 'STALE_SOURCE' USING ERRCODE='40001'; END IF;
 IF p_fields IS NULL OR cardinality(p_fields)<>6 OR ARRAY(SELECT x FROM unnest(p_fields) AS x ORDER BY x)
 IS DISTINCT FROM expected OR r.reviewer_id IS NOT NULL THEN
  RAISE EXCEPTION 'REVIEW_INCOMPLETE_OR_ALREADY_RECORDED' USING ERRCODE='22023'; END IF;
 SELECT manifest_text::jsonb->'facts' INTO f FROM portfolio_v3_register.candidates
 WHERE case_id=r.case_id AND source_version=r.source_version AND manifest_sha256=r.manifest_sha256;
 -- Unknowns/invalid values never become confirmed negatives. The immutable candidate is seed-verified by the JS extractor.
 IF jsonb_typeof(f) IS DISTINCT FROM 'object' OR EXISTS(
 SELECT 1 FROM unnest(expected) k WHERE f->k->>'value' IS NULL OR f->k->>'value'='unknown') THEN next_status:='HOLD';
 ELSIF EXISTS(SELECT 1 FROM unnest(expected) k WHERE f->k->>'value' IN ('no','before','clerical'))
 THEN next_status:='NOT_TRIGGERED'; ELSE next_status:='DISCLOSURE_REVIEW'; END IF;
 UPDATE portfolio_v3_register.records SET revision=revision+1,reviewer_id=a.user_id,
 confirmed_fields=expected,status=next_status WHERE record_id=r.record_id RETURNING * INTO r;
 INSERT INTO portfolio_v3_register.events(record_id,revision,kind,actor_id,source_version,manifest_sha256,status)
 VALUES(r.record_id,r.revision,'REVIEWED',a.user_id,r.source_version,r.manifest_sha256,r.status);
 RETURN portfolio_v3_register.view_record(r.record_id);
END$$;

CREATE FUNCTION public.register_v3_demo() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('cases',(
 SELECT jsonb_agg(jsonb_build_object('id',c.case_id,'manifestText',c.manifest_text,
 'manifestSha256',c.manifest_sha256,'activeHash',h.manifest_sha256) ORDER BY c.case_id)
 FROM portfolio_v3_register.candidates c JOIN portfolio_v3_register.case_heads h
 ON c.case_id=h.case_id AND c.source_version=h.source_version AND c.manifest_sha256=h.manifest_sha256),
 'anchors',(SELECT jsonb_agg(metadata ORDER BY anchor_id,version) FROM portfolio_v3_register.regulatory_anchors),
 'modelEvidence',(SELECT jsonb_build_object('runId',run_id,'reportText',report_text,
 'reportSha256',report_sha256,'rawSha256',raw_sha256,'rubricSha256',rubric_sha256,'persistedAt',created_at)
 FROM portfolio_v3_register.model_experiments WHERE run_id='smollm2-q4-12-cases-v1'))
$$;
REVOKE ALL ON FUNCTION public.register_v3_demo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_v3_demo() TO service_role;
REVOKE ALL ON FUNCTION public.register_v3_start(text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.register_v3_get(uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.register_v3_refresh(uuid,integer) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.register_v3_confirm(uuid,integer,text,text[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.register_v3_start(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_v3_get(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_v3_refresh(uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_v3_confirm(uuid,integer,text,text[]) TO authenticated;
COMMIT;
