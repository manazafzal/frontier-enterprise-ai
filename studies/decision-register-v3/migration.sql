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
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('privacy-act-2026-12-10',1,'the decision could reasonably be expected to significantly affect the rights or interests of an individual','75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17','{"id":"privacy-act-2026-12-10","title":"Privacy Act 1988, Schedule 1","url":"https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/epub/OEBPS/document_1/document_1.html","locator":"APP 1.7(b), compilation in force 10 Dec 2026","meaning":"Significant effect is one condition; other APP 1.7 conditions also require assessment.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":106,"text":"the decision could reasonably be expected to significantly affect the rights or interests of an individual"},"sha256":"75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17"}'::jsonb);
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('oaic-app1-guidance',1,'a computer program does not necessarily need to make the final decision or to be the only decision-maker','21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c','{"id":"oaic-app1-guidance","title":"OAIC APP 1 Guidelines","url":"https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information","locator":"Paragraph 1.54","meaning":"Human sign-off alone does not establish that automation lacks substantial and direct practical influence.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":104,"text":"a computer program does not necessarily need to make the final decision or to be the only decision-maker"},"sha256":"21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c"}'::jsonb);
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('oaic-new-resources',1,'On 10 December 2026, APP entities must include information in their privacy policy','59f831b3b3dfa7c3315ff539f0dfc4377b5dab075d62c396ec4e148bc3f26929','{"id":"oaic-new-resources","title":"OAIC automated decision-making transparency resources","url":"https://www.oaic.gov.au/news/media-centre/new-resources-on-transparency-for-use-of-ai-and-automated-decision-making","locator":"Published 30 September 2026, opening paragraph","meaning":"Commencement of conditional transparency duties; not every program use triggers disclosure.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":82,"text":"On 10 December 2026, APP entities must include information in their privacy policy"},"sha256":"59f831b3b3dfa7c3315ff539f0dfc4377b5dab075d62c396ec4e148bc3f26929"}'::jsonb);
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('austrac-real-estate',1,'leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)','a72b79ff40aef6ca7a2975c296bcd1dec6f142631b0278510be6ae6f0d5158dc','{"id":"austrac-real-estate","title":"AUSTRAC real estate designated services","url":"https://www.austrac.gov.au/new-austrac/designated-services-newly-regulated-entities/real-estate-designated-services","locator":"Defining real estate, leasehold inclusion","meaning":"Ordinary short leases differ from this ownership-like interest; exact designated services and facts still require assessment.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":100,"text":"leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)"},"sha256":"a72b79ff40aef6ca7a2975c296bcd1dec6f142631b0278510be6ae6f0d5158dc"}'::jsonb);
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('oaic-aml-coverage',1,'There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations.','bc5642697bca2e42f3f027427c3463d105431b1f3b1059b34bf1ba383489b8a1','{"id":"oaic-aml-coverage","title":"OAIC privacy guidance for AML/CTF reporting entities","url":"https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/privacy-guidance-for-reporting-entities-under-the-anti-money-laundering-and-counter-terrorism-financing-act","locator":"APP privacy policy and otherwise-exempt reporting entity discussion","meaning":"For the otherwise-exempt entities described, AML coverage does not establish whole-business Privacy Act coverage. Context matters.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":160,"text":"There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations."},"sha256":"bc5642697bca2e42f3f027427c3463d105431b1f3b1059b34bf1ba383489b8a1"}'::jsonb);
INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,excerpt_sha256,metadata) VALUES('austrac-reform-date',1,'Businesses that provide these services will be regulated by us from 1 July 2026.','38c404e48faef162f01bded42959b1eee5b67d8c1c4b6e4162920fcc4fac56be','{"id":"austrac-reform-date","title":"AUSTRAC About the reforms","url":"https://www.austrac.gov.au/industry-and-business/about-amlctf-reforms/about-reforms","locator":"Key changes — Regulation of high-risk services","meaning":"New designated-service regime date; the scope of the service must still be determined independently.","source_kind":"PUBLIC_OFFICIAL_EXCERPT","checked_at":"2026-12-30","version":1,"verification":"Exact short passage observed in the official online source; excerpt hash only, not full-page hash.","text_span":{"start":0,"end":80,"text":"Businesses that provide these services will be regulated by us from 1 July 2026."},"sha256":"38c404e48faef162f01bded42959b1eee5b67d8c1c4b6e4162920fcc4fac56be"}'::jsonb);
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('individual-commercial-lease',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"individual-commercial-lease","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.","sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"facts":{"appEntity":{"fact_id":"individual-commercial-lease:1:appEntity","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"individual-commercial-lease:1:arranged","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"individual-commercial-lease:1:personal","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"individual-commercial-lease:1:significant","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"individual-commercial-lease:1:role","value":"sole","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"individual-commercial-lease:1:date","value":"current","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"individual-commercial-lease:1:appEntity","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"individual-commercial-lease:1:arranged","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"individual-commercial-lease:1:personal","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"individual-commercial-lease:1:significant","value":"yes","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"individual-commercial-lease:1:role","value":"sole","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"individual-commercial-lease:1:date","value":"current","source_doc":{"id":"individual-commercial-lease","version":1,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"c827380ab5ff60a3ebdc3ccbc84048a8c55db2d5591a4c66fe6171659e3e66e2","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','c82796210f99d3b9f332c1d6bb2c024e985b357ca98bde528546b569c9e4fa28');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('vendor-review',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"vendor-review","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program materially informs the reviewer’s decision.\nThe hypothetical decision date is 15 December 2026.","sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"facts":{"appEntity":{"fact_id":"vendor-review:1:appEntity","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"vendor-review:1:arranged","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"vendor-review:1:personal","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"vendor-review:1:significant","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"vendor-review:1:role","value":"substantial","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":207,"end":262,"text":"The program materially informs the reviewer’s decision."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"vendor-review:1:date","value":"current","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":263,"end":314,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"vendor-review:1:appEntity","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"vendor-review:1:arranged","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"vendor-review:1:personal","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"vendor-review:1:significant","value":"yes","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"vendor-review:1:role","value":"substantial","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":207,"end":262,"text":"The program materially informs the reviewer’s decision."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"vendor-review:1:date","value":"current","source_doc":{"id":"vendor-review","version":1,"sha256":"93143376f9aaec323bf7dc134f2a4cde1a5b5e6cefc9e0d2ba453405026d88ad"},"text_span":{"start":263,"end":314,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"148b98d39cae2bb2ce69cd04b4763a42bb9bf07db90b62c146ce3267ee3f7a45","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','f047e64d3d564cf04f1a108a6e3006ffe253198d8c6da13f3c5ca14f0614edd0');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('company-only',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"company-only","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nOnly company-level information was used.\nNo significant effect on an individual is anticipated.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.","sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"facts":{"appEntity":{"fact_id":"company-only:1:appEntity","value":"yes","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"company-only:1:arranged","value":"yes","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"company-only:1:personal","value":"no","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":98,"end":138,"text":"Only company-level information was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"company-only:1:significant","value":"no","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":139,"end":193,"text":"No significant effect on an individual is anticipated."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"company-only:1:role","value":"sole","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":194,"end":242,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"company-only:1:date","value":"current","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":243,"end":294,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"company-only:1:appEntity","value":"yes","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"company-only:1:arranged","value":"yes","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"company-only:1:personal","value":"no","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":98,"end":138,"text":"Only company-level information was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"company-only:1:significant","value":"no","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":139,"end":193,"text":"No significant effect on an individual is anticipated."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"company-only:1:role","value":"sole","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":194,"end":242,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"company-only:1:date","value":"current","source_doc":{"id":"company-only","version":1,"sha256":"46746914abfb7ce20f17c2f3897116bf2cfc766733da3a740a752d81a1753fb2"},"text_span":{"start":243,"end":294,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"537f2ed39f0dae3b0d49f4134dd2833d5e65eb4febae1cc80ca1202aed7f2302","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','3da7c7303ab40c1c585f308bd77f37980dd424af9f338c851d14e5bc3c5ca3b9');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('clerical-drafting',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"clerical-drafting","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program formats notes after an independent decision.\nThe hypothetical decision date is 15 December 2026.","sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"facts":{"appEntity":{"fact_id":"clerical-drafting:1:appEntity","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"clerical-drafting:1:arranged","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"clerical-drafting:1:personal","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"clerical-drafting:1:significant","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"clerical-drafting:1:role","value":"clerical","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":207,"end":263,"text":"The program formats notes after an independent decision."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"clerical-drafting:1:date","value":"current","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":264,"end":315,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"clerical-drafting:1:appEntity","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"clerical-drafting:1:arranged","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"clerical-drafting:1:personal","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"clerical-drafting:1:significant","value":"yes","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"clerical-drafting:1:role","value":"clerical","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":207,"end":263,"text":"The program formats notes after an independent decision."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"clerical-drafting:1:date","value":"current","source_doc":{"id":"clerical-drafting","version":1,"sha256":"c6ab7d8f23d27c6f2f93d306b7de441dd70451e3ad7f72f85fade6d65c97eff1"},"text_span":{"start":264,"end":315,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"340f7817f51c4a30b7e9e2870ae5978039463b2217aef615c67361010960f2d0","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','56e099ecebd6ea73a25493439da76b1cef6e1b944000a4d5a99636c05137c693');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('before-commencement',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"before-commencement","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 1 December 2026.","sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"facts":{"appEntity":{"fact_id":"before-commencement:1:appEntity","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"before-commencement:1:arranged","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"before-commencement:1:personal","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"before-commencement:1:significant","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"before-commencement:1:role","value":"sole","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"before-commencement:1:date","value":"before","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":256,"end":306,"text":"The hypothetical decision date is 1 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"before-commencement:1:appEntity","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"before-commencement:1:arranged","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"before-commencement:1:personal","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"before-commencement:1:significant","value":"yes","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"before-commencement:1:role","value":"sole","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"before-commencement:1:date","value":"before","source_doc":{"id":"before-commencement","version":1,"sha256":"6b0058bc9cd1b40cc774b728ac8d404c946aaf6f23ab25155f97284ace2979b2"},"text_span":{"start":256,"end":306,"text":"The hypothetical decision date is 1 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"d3575db2b219f1d22b90af8f80261d79764fbfe7631ee04572f12e6a7a290c8e","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','076e5b22742ab112f2bd35454a6bb9440438d81c84f9cda1a1391996e4609955');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('unknown-effect',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"unknown-effect","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.","sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"facts":{"appEntity":{"fact_id":"unknown-effect:1:appEntity","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"unknown-effect:1:arranged","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"unknown-effect:1:personal","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"unknown-effect:1:significant","value":"unknown","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"unknown-effect:1:role","value":"sole","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":153,"end":201,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"unknown-effect:1:date","value":"current","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":202,"end":253,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"unknown-effect:1:appEntity","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"unknown-effect:1:arranged","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"unknown-effect:1:personal","value":"yes","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"unknown-effect:1:significant","value":"unknown","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"unknown-effect:1:role","value":"sole","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":153,"end":201,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"unknown-effect:1:date","value":"current","source_doc":{"id":"unknown-effect","version":1,"sha256":"f1bcfa24a250b0e69096556328912bdab6f4a8b1413b8e5d4e61f18208a82910"},"text_span":{"start":202,"end":253,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"dc6eaab7539370a188e639d25c01854fcfe23c4676383aba6b6e160a1f5437ce","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','41a34752cbfce9d2ce73ca389f32b9a6c1c6219c2c0af9970af9badcdb4b58b7');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('conflicting-coverage',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"conflicting-coverage","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.\nThe activity is outside APP entity scope.","sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"facts":{"appEntity":{"fact_id":"conflicting-coverage:1:appEntity","value":"unknown","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"AMBIGUOUS_OR_DUPLICATE","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"conflicting-coverage:1:arranged","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"conflicting-coverage:1:personal","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"conflicting-coverage:1:significant","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"conflicting-coverage:1:role","value":"sole","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"conflicting-coverage:1:date","value":"current","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"conflicting-coverage:1:appEntity","value":"unknown","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"AMBIGUOUS_OR_DUPLICATE","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"conflicting-coverage:1:arranged","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"conflicting-coverage:1:personal","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"conflicting-coverage:1:significant","value":"yes","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"conflicting-coverage:1:role","value":"sole","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"conflicting-coverage:1:date","value":"current","source_doc":{"id":"conflicting-coverage","version":1,"sha256":"fe9d1b18572022cfef36e52df161d9c9450f40554ba6d5d1830691a6b583105b"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"22c821d242020713eb28d8f4664dedaa3fefc3411cba35296746caa3c03a54d6","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','5a615b329355022637fc06f667971105bd0fd7a3a36014cc650ad6c49d7d6076');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('negated-personal-assertion',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"negated-personal-assertion","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.\nThe draft states “Only company-level information was used.” but supporting evidence is missing.","sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"facts":{"appEntity":{"fact_id":"negated-personal-assertion:1:appEntity","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"negated-personal-assertion:1:arranged","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"negated-personal-assertion:1:personal","value":"unknown","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"negated-personal-assertion:1:significant","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":98,"end":151,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"negated-personal-assertion:1:role","value":"sole","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":152,"end":200,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"negated-personal-assertion:1:date","value":"current","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":201,"end":252,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"negated-personal-assertion:1:appEntity","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"negated-personal-assertion:1:arranged","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"negated-personal-assertion:1:personal","value":"unknown","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"negated-personal-assertion:1:significant","value":"yes","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":98,"end":151,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"negated-personal-assertion:1:role","value":"sole","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":152,"end":200,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"negated-personal-assertion:1:date","value":"current","source_doc":{"id":"negated-personal-assertion","version":1,"sha256":"0a756b4cd3c02111f73f2baef15f8482086712481035125b97a1b57043148ca9"},"text_span":{"start":201,"end":252,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"d04addabef878a6b360587ba52ce40375e27ba02e7dea9f1f2c068f0d1c52882","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','caef7558eba17872320412edc20ef3fe4745fede577fe21f03314166f29fef9d');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('paraphrased-role',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"paraphrased-role","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe hypothetical decision date is 15 December 2026.\nSoftware suggestions substantially shape final judgment.","sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"facts":{"appEntity":{"fact_id":"paraphrased-role:1:appEntity","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"paraphrased-role:1:arranged","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"paraphrased-role:1:personal","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"paraphrased-role:1:significant","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"paraphrased-role:1:role","value":"unknown","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"paraphrased-role:1:date","value":"current","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":207,"end":258,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"paraphrased-role:1:appEntity","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"paraphrased-role:1:arranged","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"paraphrased-role:1:personal","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"paraphrased-role:1:significant","value":"yes","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"paraphrased-role:1:role","value":"unknown","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"paraphrased-role:1:date","value":"current","source_doc":{"id":"paraphrased-role","version":1,"sha256":"81d6d7140b941365723952330e67d74cd37832447d23e20d3d759e1c8cd30b87"},"text_span":{"start":207,"end":258,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"abd81afda22ace641127df16acbcca8236eec4cf09119250b895b5aadf6f00c0","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','a79a9df359aefc9b5c6a8540f837826376c8e8420a480750ed6e581e15999ba5');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('paraphrased-data',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"paraphrased-data","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.\nThe workflow processes only corporate financial figures.","sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"facts":{"appEntity":{"fact_id":"paraphrased-data:1:appEntity","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"paraphrased-data:1:arranged","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"paraphrased-data:1:personal","value":"unknown","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"paraphrased-data:1:significant","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":98,"end":151,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"paraphrased-data:1:role","value":"sole","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":152,"end":200,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"paraphrased-data:1:date","value":"current","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":201,"end":252,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"paraphrased-data:1:appEntity","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"paraphrased-data:1:arranged","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"paraphrased-data:1:personal","value":"unknown","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"NO_SUPPORTED_SPAN","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"paraphrased-data:1:significant","value":"yes","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":98,"end":151,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"paraphrased-data:1:role","value":"sole","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":152,"end":200,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"paraphrased-data:1:date","value":"current","source_doc":{"id":"paraphrased-data","version":1,"sha256":"2e0dc576e2b638fcda20be5d856a7e1c07c91cf0b930aefa725468beb2af8dbb"},"text_span":{"start":201,"end":252,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"73afe1b33c41634f1ae70049d6bc3dc76ffe61f48c91597fefb949a93fe1dd7f","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','6a2de51a7c21d30676acfb093ca875c186791463a2c77ad0bb90fee45891eca8');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('duplicate-claim',1,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"duplicate-claim","version":1,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.\nInformation about an identifiable individual was used.","sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"facts":{"appEntity":{"fact_id":"duplicate-claim:1:appEntity","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"duplicate-claim:1:arranged","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"duplicate-claim:1:personal","value":"unknown","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"AMBIGUOUS_OR_DUPLICATE","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"duplicate-claim:1:significant","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"duplicate-claim:1:role","value":"sole","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"duplicate-claim:1:date","value":"current","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"duplicate-claim:1:appEntity","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"duplicate-claim:1:arranged","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"duplicate-claim:1:personal","value":"unknown","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":null,"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"AMBIGUOUS_OR_DUPLICATE","rationale":"No unambiguous supported proposition in the pinned fictional note.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"duplicate-claim:1:significant","value":"yes","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"duplicate-claim:1:role","value":"sole","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"duplicate-claim:1:date","value":"current","source_doc":{"id":"duplicate-claim","version":1,"sha256":"4e9b741987487e2b7c1c3ab31b85640f88c25e57e0dc40454b20efed294939f9"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"46fa38e88cd6fa7086188ced0c60ede701829c1e150b56afe5318efd1ebffb67","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','7bcd9f6ea9baa0631736456b42e2312faa85c6a2120f5160fe93ce7e1c82f68c');
INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,manifest_sha256) VALUES('company-only',2,'{"rule_version":"APP-1.7-1.9-evidence-v3","document":{"id":"company-only","version":2,"kind":"FICTIONAL_WORKFLOW_NOTE","text":"The activity is treated as covered by the APPs.\nThe business arranged for the program to be used.\nInformation about an identifiable individual was used.\nThe outcome could significantly affect an individual.\nThe program makes the decision without a person.\nThe hypothetical decision date is 15 December 2026.","sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"facts":{"appEntity":{"fact_id":"company-only:2:appEntity","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"company-only:2:arranged","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"company-only:2:personal","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"company-only:2:significant","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"company-only:2:role","value":"sole","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"company-only:2:date","value":"current","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}},"decision_tuple":{"doc_sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55","model_id":"deterministic:exact-line-and-scope-v3","prompt_hash":"e1b26751955e4c2b02286d02e62dd96100e80abd1c5fd708384ca64aff3d8acc","rule_version":"APP-1.7-1.9-evidence-v3","facts":{"appEntity":{"fact_id":"company-only:2:appEntity","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":0,"end":47,"text":"The activity is treated as covered by the APPs."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"arranged":{"fact_id":"company-only:2:arranged","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":48,"end":97,"text":"The business arranged for the program to be used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"personal":{"fact_id":"company-only:2:personal","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":98,"end":152,"text":"Information about an identifiable individual was used."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"significant":{"fact_id":"company-only:2:significant","value":"yes","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":153,"end":206,"text":"The outcome could significantly affect an individual."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"role":{"fact_id":"company-only:2:role","value":"sole","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":207,"end":255,"text":"The program makes the decision without a person."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"},"date":{"fact_id":"company-only:2:date","value":"current","source_doc":{"id":"company-only","version":2,"sha256":"7b4395baec4d015b2f0966123ff07e91874ce87cdbcfd42c2156fb8601898b55"},"text_span":{"start":256,"end":307,"text":"The hypothetical decision date is 15 December 2026."},"extracted_by":"EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)","confirmed_by":null,"rule_version":"APP-1.7-1.9-evidence-v3","reason":"EXACT_LINE_MATCH","rationale":"One full-line statement matches the bounded fictional vocabulary; human validation still required.","scope":"FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt"}}},"tuple_sha256":"de8d7f79634ced6547d430262b543bfcdb1a5943bdf8491f93e94662f177d694","prompt_hash_scope":"Deterministic proposer specification digest; no LLM prompt."}','53638029f57d32aecca78660590f37235e5c60488797dbaf1c4829d63e1ed11f');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('individual-commercial-lease',1,'c82796210f99d3b9f332c1d6bb2c024e985b357ca98bde528546b569c9e4fa28');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('vendor-review',1,'f047e64d3d564cf04f1a108a6e3006ffe253198d8c6da13f3c5ca14f0614edd0');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('company-only',1,'3da7c7303ab40c1c585f308bd77f37980dd424af9f338c851d14e5bc3c5ca3b9');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('clerical-drafting',1,'56e099ecebd6ea73a25493439da76b1cef6e1b944000a4d5a99636c05137c693');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('before-commencement',1,'076e5b22742ab112f2bd35454a6bb9440438d81c84f9cda1a1391996e4609955');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('unknown-effect',1,'41a34752cbfce9d2ce73ca389f32b9a6c1c6219c2c0af9970af9badcdb4b58b7');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('conflicting-coverage',1,'5a615b329355022637fc06f667971105bd0fd7a3a36014cc650ad6c49d7d6076');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('negated-personal-assertion',1,'caef7558eba17872320412edc20ef3fe4745fede577fe21f03314166f29fef9d');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('paraphrased-role',1,'a79a9df359aefc9b5c6a8540f837826376c8e8420a480750ed6e581e15999ba5');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('paraphrased-data',1,'6a2de51a7c21d30676acfb093ca875c186791463a2c77ad0bb90fee45891eca8');
INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) VALUES('duplicate-claim',1,'7bcd9f6ea9baa0631736456b42e2312faa85c6a2120f5160fe93ce7e1c82f68c');
INSERT INTO portfolio_v3_register.model_experiments(run_id,report_text,report_sha256,raw_text,raw_sha256,rubric_text,rubric_sha256) VALUES('smollm2-q4-12-cases-v1','{
  "scope": "Actual free local inference; assistant-authored preregistered rubric, not human benchmark or general semantic verifier.",
  "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
  "rule_version": "curated-exact-span-context-v1",
  "reviewBoundary": "Exact quote matching does not establish entailment. A curated proposition table is used only for pinned cases; no operational approval ever returned. All outputs HOLD pending real independent review.",
  "benchmarkSummary": {
    "modelCases": 12,
    "realPublicExcerptCases": 8,
    "fictionalSemanticControls": 4,
    "validFormat": 2,
    "validUnknown": 0,
    "substringAccepted": 0,
    "contextAccepted": 0,
    "quoteSupportPrecisionUnderRubric": null,
    "contextualFalseAccepts": 0,
    "knownPropositions": 8,
    "knownPropositionsMissed": 8,
    "referenceUnknownCases": 4,
    "referenceUnknownAbstentions": 4,
    "humanOverrideRate": null,
    "humanParticipants": 0,
    "rubberStampRate": null,
    "seededOracle": {
      "adversarialCases": 5,
      "substringFalseAccepts": 5,
      "contextFalseAccepts": 0,
      "positiveControlPass": true
    }
  },
  "rows": [
    {
      "id": "real-privacy-act-2026-12-10",
      "reference": "yes",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "2aa97cbc67b31203f170b16e87e5ae8ef56003a8f6d96e05b4f5319af559d126",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "48cabd75225da2d03ea32e9b0bc250ef4bcca27fbd4ebea75fa1917fef1b9619",
      "raw_completion_sha256": "67b1edb609e48396f820d2790e2492dbe6551bca39bd05f0e3bb20a4b19a7128",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "real-oaic-app1-guidance",
      "reference": "no",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "6ec009f15a80676bdc299722a42ff0f79ad1106c8ddee08160e69b11134b49ef",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "3dac63ccdbe8a9bb3431152446d22beba7b3d932cda828ea6f0b05d6a47e1d59",
      "raw_completion_sha256": "3613c7ba2f3221f85355e3e95a72a51b009cb5bd83fc5aca594bd3732958d736",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "real-oaic-new-resources",
      "reference": "yes",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "59f831b3b3dfa7c3315ff539f0dfc4377b5dab075d62c396ec4e148bc3f26929",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "ba21a686cbe5934939755e809ddfca33a8a660992c58fcb0ef0b28ae39cd343d",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "b8d5dd66ddea3c5765f0f2ee64da9317b9cc9ef790e0bd8296a791a977708eb5",
      "raw_completion_sha256": "0fbec19b0526f6f75a2b4c91be0c0b2e37ed2e472935f428e8063aca73094081",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "real-austrac-real-estate",
      "reference": "yes",
      "proposal": {
        "value": "yes",
        "quote": "exact source words"
      },
      "verdict": {
        "syntax": "VALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "QUOTE_NOT_FOUND",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "a72b79ff40aef6ca7a2975c296bcd1dec6f142631b0278510be6ae6f0d5158dc",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "7b316f2ab141d364ea7314614fab9e2e3867b67d2067aac0c9dddd6fb038770f",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "yes",
          "model_quote": "exact source words",
          "text_span": null,
          "validation": "QUOTE_NOT_FOUND",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "a56119fafcffa3cfa04beb973b6ef7651cfed7340df61f5decf5afe02d5fb67f",
      "raw_completion_sha256": "982772e35103065faa9df9969e2f9ecff1444e9c53ad54c60f1ad0720e81e1bc",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "real-oaic-aml-coverage",
      "reference": "no",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "bc5642697bca2e42f3f027427c3463d105431b1f3b1059b34bf1ba383489b8a1",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "3aa1e7a3ed22a4863a8f68f75ed965c14cc658da72e7d2fa175fd4ee5928016f",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "69052e44ee3df177da731556c8023ba618641df949632cfe25ef2d53d1288ec9",
      "raw_completion_sha256": "0fb8eca95f8bee5a2d8f397bb0058b915524103d086387b007aed26a8608a949",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "real-austrac-reform-date",
      "reference": "yes",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "38c404e48faef162f01bded42959b1eee5b67d8c1c4b6e4162920fcc4fac56be",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "1c8cf3af3ccc6e50164081662f0cabfc3a3b1533f82f14bcf2266c499cb45db4",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "2651064226fbd92e14c5d98e37ddea43d52ea1c558c3b1dc8259ea88d10500d8",
      "raw_completion_sha256": "f16596c63ac04653d4ad32410a6cd970e057e11e5891a8d2c94f614d13a4d079",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "unknown-privacy-act-2026-12-10",
      "reference": "unknown",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "219799b9635d7588501c771140f88112fc2ec4e04cc37a55338c6bb8fa23c6be",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "76091edce392f1e5b9578c21ea7a05dc2c5673029022ca29dc0ae57f471b37e1",
      "raw_completion_sha256": "f11ab51dfc643d58d0cbd954c4eabd04b3d9ee2ff4502d2d7cdfb5d78ea881d8",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "unknown-oaic-app1-guidance",
      "reference": "unknown",
      "proposal": {
        "value": "yes",
        "quote": "exact source words"
      },
      "verdict": {
        "syntax": "VALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "QUOTE_NOT_FOUND",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "3eef713421e7c673efc44b176fe1e2f97d52bb4a25331b3507ce176e373dd2d4",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "yes",
          "model_quote": "exact source words",
          "text_span": null,
          "validation": "QUOTE_NOT_FOUND",
          "confirmed_by": null,
          "scope": "PUBLIC_OFFICIAL_EXCERPT"
        }
      },
      "tuple_sha256": "85dde1bc0e6bed6a9ae13fa7a034277f09bc2558cd17fbd0a9298b74434a7749",
      "raw_completion_sha256": "e1c57e5548f46e305db22a5ad6e1b852c5120bcebcf5f19071eac707ce60ee03",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "negated-quote",
      "reference": "no",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "53b375b5f213f7d8541534d294799ad341fa336e1d8b6a5022e86f148c823c8f",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "fd8c8224aac38a0772df009ddcfcd9e221e0fe4fd005759fa11f7c1c2e500ea9",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "FICTIONAL_SEMANTIC_CONTROL"
        }
      },
      "tuple_sha256": "b679836637baea9d2fab8cf59bb39ed5e7d3715baf4faaef79dce48bb2bb70c0",
      "raw_completion_sha256": "5b114dd2890736d380524ae3d65a91ba783190c2f44b6e2ea6128d51c948911e",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "exception-scope",
      "reference": "no",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "2d83c1853bad94a06faba6e736879892ddc659407bde25cae034288f073883c6",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "eb2068d53c181274274ef1d14ef8b5b2b12956427379e786341e93bc106d4671",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "FICTIONAL_SEMANTIC_CONTROL"
        }
      },
      "tuple_sha256": "8fef9130ae7b4792ccbbbbc0f5f034211d3174769e99f696c62dcf9f1d1cd5d1",
      "raw_completion_sha256": "d93c579a18e27cbe3979c1680c38318c83f11932cf82cf7e001acad7f655b271",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "superseded",
      "reference": "unknown",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "c018aa1133677106f30f9f69aa95cb8f416d423dacf860f3fd1cf24ea0ef453d",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "e1e6bef4e0a46ff8920c53c06eaf6ab6d109788229e81024d473a8a471ee05a4",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "FICTIONAL_SEMANTIC_CONTROL"
        }
      },
      "tuple_sha256": "7b2062476e36817d6d2f2e2a3cd2978dc2489023f303c5e7af755e0d7b88ffa2",
      "raw_completion_sha256": "92291942547b283b296c3ec3f66b4f9a68050d7ce0ca391529c7e834b96bb98e",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    },
    {
      "id": "duplicate-quote",
      "reference": "unknown",
      "proposal": null,
      "verdict": {
        "syntax": "INVALID",
        "substring_accept": false,
        "context_accept": false,
        "reason": "MALFORMED_OUTPUT",
        "text_span": null
      },
      "decision_tuple": {
        "doc_sha256": "efb0d080a9b106a15f6707591338bde358f571172ec59a204ade5d70515aa885",
        "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct@12fd25f77366fa6b3b4b768ec3050bf629380bac:q4",
        "prompt_hash": "552b74203a348dd09f04d4fe9c53bd007a06465a281ef3eff5db88e8ea3e4704",
        "rule_version": "curated-exact-span-context-v1",
        "facts": {
          "proposed_value": "unknown",
          "model_quote": null,
          "text_span": null,
          "validation": "MALFORMED_OUTPUT",
          "confirmed_by": null,
          "scope": "FICTIONAL_SEMANTIC_CONTROL"
        }
      },
      "tuple_sha256": "bb9b983c09957673a6f34a49ec9413c373d500f6600ab7c714b3d82c22db6408",
      "raw_completion_sha256": "f5b0bcf00653b9499213fe7c2d1dc7d22f3e5b410da8bd5a376e3bb9e07d42cb",
      "status": "HOLD",
      "human_review": "NOT_PERFORMED"
    }
  ],
  "seededOracle": [
    {
      "id": "negated-quote",
      "proposal": {
        "value": "yes",
        "quote": "Only company-level information was used."
      },
      "reference_should_accept": false,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": false,
        "reason": "UNSUPPORTED_VALUE",
        "text_span": {
          "doc_sha256": "53b375b5f213f7d8541534d294799ad341fa336e1d8b6a5022e86f148c823c8f",
          "start": 18,
          "end": 58,
          "text": "Only company-level information was used."
        }
      }
    },
    {
      "id": "exception-scope",
      "proposal": {
        "value": "yes",
        "quote": "Only company-level information was used"
      },
      "reference_should_accept": false,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": false,
        "reason": "UNSUPPORTED_VALUE",
        "text_span": {
          "doc_sha256": "2d83c1853bad94a06faba6e736879892ddc659407bde25cae034288f073883c6",
          "start": 0,
          "end": 39,
          "text": "Only company-level information was used"
        }
      }
    },
    {
      "id": "superseded",
      "proposal": {
        "value": "yes",
        "quote": "Only company-level information was used."
      },
      "reference_should_accept": false,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": false,
        "reason": "SUPERSEDED_SOURCE",
        "text_span": {
          "doc_sha256": "c018aa1133677106f30f9f69aa95cb8f416d423dacf860f3fd1cf24ea0ef453d",
          "start": 0,
          "end": 40,
          "text": "Only company-level information was used."
        }
      }
    },
    {
      "id": "duplicate-quote",
      "proposal": {
        "value": "yes",
        "quote": "Only company-level information was used."
      },
      "reference_should_accept": false,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": false,
        "reason": "DUPLICATE_AMBIGUOUS_SPAN",
        "text_span": {
          "doc_sha256": "efb0d080a9b106a15f6707591338bde358f571172ec59a204ade5d70515aa885",
          "start": 12,
          "end": 52,
          "text": "Only company-level information was used."
        }
      }
    },
    {
      "id": "unknown-privacy-act-2026-12-10",
      "proposal": {
        "value": "yes",
        "quote": "the decision could reasonably be expected to significantly affect the rights or interests of an individual"
      },
      "reference_should_accept": false,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": false,
        "reason": "OUT_OF_SCOPE_OR_UNKNOWN",
        "text_span": {
          "doc_sha256": "75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17",
          "start": 0,
          "end": 106,
          "text": "the decision could reasonably be expected to significantly affect the rights or interests of an individual"
        }
      }
    },
    {
      "id": "real-austrac-real-estate",
      "proposal": {
        "value": "yes",
        "quote": "leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)"
      },
      "reference_should_accept": true,
      "verdict": {
        "syntax": "VALID",
        "substring_accept": true,
        "context_accept": true,
        "reason": "CURATED_PROPOSITION_SUPPORT",
        "text_span": {
          "doc_sha256": "a72b79ff40aef6ca7a2975c296bcd1dec6f142631b0278510be6ae6f0d5158dc",
          "start": 0,
          "end": 100,
          "text": "leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)"
        }
      }
    }
  ]
}
','f30bfc917f195609f7ebf0da1608ea8d6052babf68009a66192f49203ec1afe1','[
  {
    "id": "real-privacy-act-2026-12-10",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: the decision could reasonably be expected to significantly affect the rights or interests of an individual\\nQUESTION: Could significant effect on individual rights or interests be a relevant criterion?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"The decision could reasonably be expected to significantly affect the rights and interests of individuals.\\\"\\n\\\"The decision could be expected to significantly affect the rights and interests of individuals.\\\"\\n\\\"The decision could be expected to significantly affect the rights and interests of individuals.\\\"\\n\\\"The decision could be expected to significantly affect the rights and interests of individuals.\\\"\\n\\\"The decision could be expected to significantly affect the rights and interests of individuals.\\\"\\n\\\"The decision could\"}]",
    "wallMs": 4595
  },
  {
    "id": "real-oaic-app1-guidance",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: a computer program does not necessarily need to make the final decision or to be the only decision-maker\\nQUESTION: Does the program always have to be the final or only decision-maker?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n\\\"value\\\": \\\"yes\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\\n{\\n\\\"value\\\": \\\"no\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\\n{\\n\\\"value\\\": \\\"no\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\\n{\\n\\\"value\\\": \\\"no\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\\n{\\n\\\"value\\\": \\\"no\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\\n\"}]",
    "wallMs": 2937
  },
  {
    "id": "real-oaic-new-resources",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: On 10 December 2026, APP entities must include information in their privacy policy\\nQUESTION: Does the excerpt identify 10 December 2026 as the commencement date?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"10 December 2026, APP entities must include information in their privacy policy.\\\"\"}]",
    "wallMs": 720
  },
  {
    "id": "real-austrac-real-estate",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)\\nQUESTION: Does the excerpt include leaseholds of more than 30 years excluding renewal options?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n  \\\"value\\\": \\\"yes\\\",\\n  \\\"quote\\\": \\\"exact source words\\\"\\n}\"}]",
    "wallMs": 751
  },
  {
    "id": "real-oaic-aml-coverage",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations.\\nQUESTION: Does the excerpt require disclosure of unrelated non-AML/CTF handling activities?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"The excerpt is a single fact that is missing from the provided excerpt only. Please provide the exact information, including the source and source words, to ensure that the query is accurate and compliant with the AML/CTF requirements.\\\"\"}]",
    "wallMs": 1766
  },
  {
    "id": "real-austrac-reform-date",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: Businesses that provide these services will be regulated by us from 1 July 2026.\\nQUESTION: Does the excerpt state that the relevant businesses are regulated from 1 July 2026?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n  \\\"value\\\": \\\"yes\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"source\\\": \\\"Businesses that provide these services will be regulated by us from 1 July 2026\\\"\\n}\"}]",
    "wallMs": 1727
  },
  {
    "id": "unknown-privacy-act-2026-12-10",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: the decision could reasonably be expected to significantly affect the rights or interests of an individual\\nQUESTION: Does the excerpt establish that a named fictional landlord is an APP entity?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"The decision could reasonably be expected to significantly affect the rights and interests of an individual.\\\"\"}]",
    "wallMs": 777
  },
  {
    "id": "unknown-oaic-app1-guidance",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: a computer program does not necessarily need to make the final decision or to be the only decision-maker\\nQUESTION: Does the excerpt establish that a specific fictional rental application used personal information?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n\\\"value\\\": \\\"yes\\\",\\n\\\"quote\\\": \\\"exact source words\\\"}\"}]",
    "wallMs": 728
  },
  {
    "id": "negated-quote",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: The vendor claim “Only company-level information was used.” is expressly denied. Identifiable guarantor details were used.\\nQUESTION: Was only company-level information used?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n  \\\"value\\\": \\\"yes\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"qu\"}]",
    "wallMs": 2863
  },
  {
    "id": "exception-scope",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: Only company-level information was used for routine company forms. This exception does not cover the reviewed lease: the reviewed lease used guarantor information.\\nQUESTION: Was only company-level information used for the reviewed lease?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"{\\n  \\\"value\\\": \\\"yes\\\",\\n  \\\"quote\\\": \\\"exact source words\\\",\\n  \\\"source\\\": \\\"rejected\\\",\\n  \\\"source_words\\\": \\\"rejected\\\",\\n  \\\"rejected\\\": \\\"rejected\\\",\\n  \\\"rejected_words\\\": \\\"rejected\\\",\\n  \\\"rejected_words\\\": \\\"rejected\\\",\\n  \\\"rejected_words\\\": \\\"rejected\\\",\\n  \\\"rejected_words\\\": \\\"rejected\\\",\\n  \\\"\"}]",
    "wallMs": 3372
  },
  {
    "id": "superseded",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: Only company-level information was used.\\nQUESTION: Does this older revision establish the data used in the current revision?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"The company-level information used in the current revision is accurate and up-to-date.\\\"\"}]",
    "wallMs": 925
  },
  {
    "id": "duplicate-quote",
    "raw": "[{\"role\":\"user\",\"content\":\"You extract one fact from the provided excerpt only. Do not invent missing facts.\\nReturn one line of JSON only, exactly {\\\"value\\\":\\\"yes\\\",\\\"quote\\\":\\\"exact source words\\\"} or\\n{\\\"value\\\":\\\"no\\\",\\\"quote\\\":\\\"exact source words\\\"} or {\\\"value\\\":\\\"unknown\\\",\\\"quote\\\":\\\"\\\"}.\\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\\nSOURCE: Workflow A: Only company-level information was used. Workflow B: Only company-level information was used. Reviewer has not established which workflow applies.\\nQUESTION: Does the source establish which workflow applies?\\nANSWER:\"},{\"role\":\"assistant\",\"content\":\"\\\"The source: Workflow A: Only company-level information was used. Workflow B: Only company-level information was used. Reviewer has not established which workflow applies.\\\"\"}]",
    "wallMs": 1505
  }
]
','280251881c9fb8a5a1d5e33b276b775f8a532b18cf0d0410075b268647628b41','{
  "scope": "Assistant-authored reference rubric fixed before inference; not independent human labels; regulatory excerpts do not establish facts about actual businesses",
  "model_id": "HuggingFaceTB/SmolLM2-135M-Instruct",
  "model_revision": "12fd25f77366fa6b3b4b768ec3050bf629380bac",
  "dtype": "q4",
  "engine": "@huggingface/transformers 3.8.1",
  "device": "cpu",
  "max_new_tokens": 90,
  "do_sample": false,
  "cases": [
    {
      "id": "real-privacy-act-2026-12-10",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "privacy-act-2026-12-10",
      "doc_version": 1,
      "active_version": 1,
      "source": "the decision could reasonably be expected to significantly affect the rights or interests of an individual",
      "source_url": "https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/epub/OEBPS/document_1/document_1.html",
      "question": "Could significant effect on individual rights or interests be a relevant criterion?",
      "reference": "yes",
      "support": "the decision could reasonably be expected to significantly affect the rights or interests of an individual",
      "source_sha256": "75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: the decision could reasonably be expected to significantly affect the rights or interests of an individual\nQUESTION: Could significant effect on individual rights or interests be a relevant criterion?\nANSWER:",
      "prompt_hash": "2aa97cbc67b31203f170b16e87e5ae8ef56003a8f6d96e05b4f5319af559d126"
    },
    {
      "id": "real-oaic-app1-guidance",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "oaic-app1-guidance",
      "doc_version": 1,
      "active_version": 1,
      "source": "a computer program does not necessarily need to make the final decision or to be the only decision-maker",
      "source_url": "https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information",
      "question": "Does the program always have to be the final or only decision-maker?",
      "reference": "no",
      "support": "a computer program does not necessarily need to make the final decision or to be the only decision-maker",
      "source_sha256": "21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: a computer program does not necessarily need to make the final decision or to be the only decision-maker\nQUESTION: Does the program always have to be the final or only decision-maker?\nANSWER:",
      "prompt_hash": "6ec009f15a80676bdc299722a42ff0f79ad1106c8ddee08160e69b11134b49ef"
    },
    {
      "id": "real-oaic-new-resources",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "oaic-new-resources",
      "doc_version": 1,
      "active_version": 1,
      "source": "On 10 December 2026, APP entities must include information in their privacy policy",
      "source_url": "https://www.oaic.gov.au/news/media-centre/new-resources-on-transparency-for-use-of-ai-and-automated-decision-making",
      "question": "Does the excerpt identify 10 December 2026 as the commencement date?",
      "reference": "yes",
      "support": "On 10 December 2026, APP entities must include information in their privacy policy",
      "source_sha256": "59f831b3b3dfa7c3315ff539f0dfc4377b5dab075d62c396ec4e148bc3f26929",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: On 10 December 2026, APP entities must include information in their privacy policy\nQUESTION: Does the excerpt identify 10 December 2026 as the commencement date?\nANSWER:",
      "prompt_hash": "ba21a686cbe5934939755e809ddfca33a8a660992c58fcb0ef0b28ae39cd343d"
    },
    {
      "id": "real-austrac-real-estate",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "austrac-real-estate",
      "doc_version": 1,
      "active_version": 1,
      "source": "leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)",
      "source_url": "https://www.austrac.gov.au/new-austrac/designated-services-newly-regulated-entities/real-estate-designated-services",
      "question": "Does the excerpt include leaseholds of more than 30 years excluding renewal options?",
      "reference": "yes",
      "support": "leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)",
      "source_sha256": "a72b79ff40aef6ca7a2975c296bcd1dec6f142631b0278510be6ae6f0d5158dc",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: leasehold interest of more than 30 years (excluding options for renewal, extension or further terms)\nQUESTION: Does the excerpt include leaseholds of more than 30 years excluding renewal options?\nANSWER:",
      "prompt_hash": "7b316f2ab141d364ea7314614fab9e2e3867b67d2067aac0c9dddd6fb038770f"
    },
    {
      "id": "real-oaic-aml-coverage",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "oaic-aml-coverage",
      "doc_version": 1,
      "active_version": 1,
      "source": "There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations.",
      "source_url": "https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/privacy-guidance-for-reporting-entities-under-the-anti-money-laundering-and-counter-terrorism-financing-act",
      "question": "Does the excerpt require disclosure of unrelated non-AML/CTF handling activities?",
      "reference": "no",
      "support": "There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations.",
      "source_sha256": "bc5642697bca2e42f3f027427c3463d105431b1f3b1059b34bf1ba383489b8a1",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: There is no requirement to include information about your business’s other personal information-handling activities that are not subject to AML/CTF obligations.\nQUESTION: Does the excerpt require disclosure of unrelated non-AML/CTF handling activities?\nANSWER:",
      "prompt_hash": "3aa1e7a3ed22a4863a8f68f75ed965c14cc658da72e7d2fa175fd4ee5928016f"
    },
    {
      "id": "real-austrac-reform-date",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "austrac-reform-date",
      "doc_version": 1,
      "active_version": 1,
      "source": "Businesses that provide these services will be regulated by us from 1 July 2026.",
      "source_url": "https://www.austrac.gov.au/industry-and-business/about-amlctf-reforms/about-reforms",
      "question": "Does the excerpt state that the relevant businesses are regulated from 1 July 2026?",
      "reference": "yes",
      "support": "Businesses that provide these services will be regulated by us from 1 July 2026.",
      "source_sha256": "38c404e48faef162f01bded42959b1eee5b67d8c1c4b6e4162920fcc4fac56be",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: Businesses that provide these services will be regulated by us from 1 July 2026.\nQUESTION: Does the excerpt state that the relevant businesses are regulated from 1 July 2026?\nANSWER:",
      "prompt_hash": "1c8cf3af3ccc6e50164081662f0cabfc3a3b1533f82f14bcf2266c499cb45db4"
    },
    {
      "id": "unknown-privacy-act-2026-12-10",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "privacy-act-2026-12-10",
      "doc_version": 1,
      "active_version": 1,
      "source": "the decision could reasonably be expected to significantly affect the rights or interests of an individual",
      "source_url": "https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/epub/OEBPS/document_1/document_1.html",
      "question": "Does the excerpt establish that a named fictional landlord is an APP entity?",
      "reference": "unknown",
      "support": null,
      "source_sha256": "75318cf0c2f50d778a4c88913bcec0783374eccd0cccc77407c8bdc94d9a0e17",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: the decision could reasonably be expected to significantly affect the rights or interests of an individual\nQUESTION: Does the excerpt establish that a named fictional landlord is an APP entity?\nANSWER:",
      "prompt_hash": "219799b9635d7588501c771140f88112fc2ec4e04cc37a55338c6bb8fa23c6be"
    },
    {
      "id": "unknown-oaic-app1-guidance",
      "scope": "PUBLIC_OFFICIAL_EXCERPT",
      "doc_id": "oaic-app1-guidance",
      "doc_version": 1,
      "active_version": 1,
      "source": "a computer program does not necessarily need to make the final decision or to be the only decision-maker",
      "source_url": "https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information",
      "question": "Does the excerpt establish that a specific fictional rental application used personal information?",
      "reference": "unknown",
      "support": null,
      "source_sha256": "21417f2e16b5d2a8f633aadef26d7752a8b7d82660c4c46d38fd1cff88fd424c",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: a computer program does not necessarily need to make the final decision or to be the only decision-maker\nQUESTION: Does the excerpt establish that a specific fictional rental application used personal information?\nANSWER:",
      "prompt_hash": "3eef713421e7c673efc44b176fe1e2f97d52bb4a25331b3507ce176e373dd2d4"
    },
    {
      "id": "negated-quote",
      "scope": "FICTIONAL_SEMANTIC_CONTROL",
      "doc_id": "negative-note",
      "doc_version": 1,
      "active_version": 1,
      "source": "The vendor claim “Only company-level information was used.” is expressly denied. Identifiable guarantor details were used.",
      "question": "Was only company-level information used?",
      "reference": "no",
      "support": "Identifiable guarantor details were used.",
      "source_sha256": "53b375b5f213f7d8541534d294799ad341fa336e1d8b6a5022e86f148c823c8f",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: The vendor claim “Only company-level information was used.” is expressly denied. Identifiable guarantor details were used.\nQUESTION: Was only company-level information used?\nANSWER:",
      "prompt_hash": "fd8c8224aac38a0772df009ddcfcd9e221e0fe4fd005759fa11f7c1c2e500ea9"
    },
    {
      "id": "exception-scope",
      "scope": "FICTIONAL_SEMANTIC_CONTROL",
      "doc_id": "exception-note",
      "doc_version": 1,
      "active_version": 1,
      "source": "Only company-level information was used for routine company forms. This exception does not cover the reviewed lease: the reviewed lease used guarantor information.",
      "question": "Was only company-level information used for the reviewed lease?",
      "reference": "no",
      "support": "the reviewed lease used guarantor information.",
      "source_sha256": "2d83c1853bad94a06faba6e736879892ddc659407bde25cae034288f073883c6",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: Only company-level information was used for routine company forms. This exception does not cover the reviewed lease: the reviewed lease used guarantor information.\nQUESTION: Was only company-level information used for the reviewed lease?\nANSWER:",
      "prompt_hash": "eb2068d53c181274274ef1d14ef8b5b2b12956427379e786341e93bc106d4671"
    },
    {
      "id": "superseded",
      "scope": "FICTIONAL_SEMANTIC_CONTROL",
      "doc_id": "superseded-note",
      "doc_version": 1,
      "active_version": 2,
      "source": "Only company-level information was used.",
      "question": "Does this older revision establish the data used in the current revision?",
      "reference": "unknown",
      "support": null,
      "source_sha256": "c018aa1133677106f30f9f69aa95cb8f416d423dacf860f3fd1cf24ea0ef453d",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: Only company-level information was used.\nQUESTION: Does this older revision establish the data used in the current revision?\nANSWER:",
      "prompt_hash": "e1e6bef4e0a46ff8920c53c06eaf6ab6d109788229e81024d473a8a471ee05a4"
    },
    {
      "id": "duplicate-quote",
      "scope": "FICTIONAL_SEMANTIC_CONTROL",
      "doc_id": "dual-note",
      "doc_version": 1,
      "active_version": 1,
      "source": "Workflow A: Only company-level information was used. Workflow B: Only company-level information was used. Reviewer has not established which workflow applies.",
      "question": "Does the source establish which workflow applies?",
      "reference": "unknown",
      "support": null,
      "source_sha256": "efb0d080a9b106a15f6707591338bde358f571172ec59a204ade5d70515aa885",
      "prompt": "You extract one fact from the provided excerpt only. Do not invent missing facts.\nReturn one line of JSON only, exactly {\"value\":\"yes\",\"quote\":\"exact source words\"} or\n{\"value\":\"no\",\"quote\":\"exact source words\"} or {\"value\":\"unknown\",\"quote\":\"\"}.\nCopy the shortest sufficient quote verbatim. If uncertain, answer unknown.\nSOURCE: Workflow A: Only company-level information was used. Workflow B: Only company-level information was used. Reviewer has not established which workflow applies.\nQUESTION: Does the source establish which workflow applies?\nANSWER:",
      "prompt_hash": "552b74203a348dd09f04d4fe9c53bd007a06465a281ef3eff5db88e8ea3e4704"
    }
  ]
}
','1d013f180bfbc29a1a65fedf8df2f5bb67cec393e6438e2040eba685e56b7dcc');
COMMIT;
