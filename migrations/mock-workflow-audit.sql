-- Local fictional workflow journal only, separate from the replay ledger.
CREATE SCHEMA mock_workflow_audit;
REVOKE ALL ON SCHEMA mock_workflow_audit FROM PUBLIC;
CREATE TABLE mock_workflow_audit.events (
  workflow_id text NOT NULL CHECK(length(workflow_id) BETWEEN 8 AND 80),
  seq integer NOT NULL CHECK(seq BETWEEN 0 AND 12),
  body jsonb NOT NULL,
  digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY(workflow_id,seq)
);
REVOKE ALL ON mock_workflow_audit.events FROM PUBLIC;
GRANT USAGE ON SCHEMA mock_workflow_audit TO agent_gateway_runtime;
GRANT SELECT,INSERT ON mock_workflow_audit.events TO agent_gateway_runtime;
