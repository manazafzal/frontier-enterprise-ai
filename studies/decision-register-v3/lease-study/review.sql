-- Local fictional fact-review protocol, not deployed. One case row serializes confirmation and amendment.
BEGIN;
CREATE SCHEMA notice_research;
CREATE TABLE notice_research.documents(
  case_id text NOT NULL,
  version integer NOT NULL CHECK(version>0),
  digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  source_text text NOT NULL,
  PRIMARY KEY(case_id, version),
  UNIQUE(case_id,version,digest)
);
CREATE TABLE notice_research.heads(
  case_id text PRIMARY KEY,
  version integer NOT NULL,
  digest text NOT NULL,
  author_id text NOT NULL,
  FOREIGN KEY(case_id,version,digest) REFERENCES notice_research.documents(case_id,version,digest)
);
CREATE TABLE notice_research.proposals(
  case_id text NOT NULL,
  version integer NOT NULL,
  digest text NOT NULL,
  value text NOT NULL CHECK(value='UNKNOWN' OR value ~ '^\d{4}-\d{2}-\d{2}$'),
  quote text,
  start_byte integer,
  end_byte integer,
  CHECK ((value='UNKNOWN' AND quote IS NULL AND start_byte IS NULL AND end_byte IS NULL)
    OR (value<>'UNKNOWN' AND quote IS NOT NULL AND start_byte>=0 AND end_byte>start_byte)),
  PRIMARY KEY(case_id,version),
  FOREIGN KEY(case_id,version,digest) REFERENCES notice_research.documents(case_id,version,digest)
);
CREATE TABLE notice_research.reviews(
  case_id text NOT NULL, version integer NOT NULL,
  reviewer_id text NOT NULL, author_id text NOT NULL,
  value text NOT NULL, digest text NOT NULL,
  CHECK (reviewer_id<>author_id),
  PRIMARY KEY(case_id,version),
  FOREIGN KEY(case_id,version) REFERENCES notice_research.proposals(case_id,version)
);
CREATE FUNCTION notice_research.immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable research record'; END $$;
CREATE TRIGGER locked_document BEFORE UPDATE OR DELETE ON notice_research.documents
FOR EACH ROW EXECUTE FUNCTION notice_research.immutable();
CREATE TRIGGER locked_proposal BEFORE UPDATE OR DELETE ON notice_research.proposals
FOR EACH ROW EXECUTE FUNCTION notice_research.immutable();
CREATE TRIGGER locked_review BEFORE UPDATE OR DELETE ON notice_research.reviews
FOR EACH ROW EXECUTE FUNCTION notice_research.immutable();
-- Executed by local trusted test operator only. This does not authenticate humans.
REVOKE ALL ON SCHEMA notice_research FROM PUBLIC;
COMMIT;
