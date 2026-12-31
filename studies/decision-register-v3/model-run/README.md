# Historical offline inference runtime

This directory is the **historical reproduction environment** for the fixed Transformers 3.8.1
experiments already recorded under the parent study's evidence. The manifest pins the exact version
already present in its lock; raw outputs and historical runtime metadata remain unchanged.

A 31 December 2026 npm advisory audit reported four high findings in this archived dependency graph
and no automatic compatible fix. This environment is not approved for deployment, an API server,
untrusted input, or a new operational use. Re-evaluate the locked raw evidence without installing
the model runtime. See [repository assurance](../../../docs/repository-assurance.md).

A separate newer candidate lock was audited, but a model-equivalence run is outstanding. Any future
runtime must be isolated, tested on exact verified model files and prompts, report its actual
versions and provenance, and produce a separate evidence artefact rather than overwrite history.
