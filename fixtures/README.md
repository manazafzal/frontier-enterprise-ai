# Frozen evidence inputs

- `gridshift-benchmark.json` is the previously embedded historical AEMO aggregate evidence. It contains derived statistics, not raw AEMO rows. Its original dataset/source metadata, benchmark SHA, and result values are unchanged.
- `supporting-browser/fixtures/layer-d.json` contains frozen synthetic Python lab traces plus archived GridShift aggregates. It retains all original values and provenance fields.

Both JSON files preserve the original literal payload bytes with a final newline. Tests pin their SHA-256 values and the phase-0 results. Their deliberately unformatted data lines are excluded from executable-code formatting and column limits.

Node 22+ and modern browsers use JSON import attributes. For the static browser workbench, serve `/run/fixtures/layer-d.json` with `Content-Type: application/json` alongside `/run/layer-d-fixtures.mjs`. For the Worker, include `fixtures/gridshift-benchmark.json` as a JSON module if uploading the unbundled source, or resolve it during the Worker deployment bundle build. Do not deploy an isolated import wrapper without its data asset.

No license grant is added; this extraction preserves existing source terms and the data attribution in the original repository.
