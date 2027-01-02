# Recorded infrastructure failure and execution-only amendment

The initially frozen runner (SHA-256 `dc3435c8de4591bd3654c4133df7adab88561f16529a038c1c69d2d9f65bf82d`)
was killed with exit 137 after 64/600 trials, after ONNX dynamic-shape memory accumulation.
All complete trial rows and metadata from that attempt are retained as
`initial-memory-failure.jsonl` and its metadata. No complete-cohort statistic is computed from it.
The cohort/prompt procedures, tool choices, oracle, action budget, CPU threads, batch size,
model weights and vocabulary are unchanged. The change is limited to:

- Disable ONNX Runtime CPU memory arena and memory pattern caching.
- Use `last_token.py` to insert a single `Gather([-1], axis=1)` on final hidden positions
  immediately before the vocabulary projection. Earlier transformer computations and the
  vocabulary matrix are unchanged. Only final-position logits were ever used by the runner.
- Validate original and transformed model SHA-256. Compare the unrestricted top token and
  four action logits on two non-cohort smoke prompts: all recorded numbers match exactly.

The amended runner is restarted from the beginning, twice. No task, content, skill, decision
threshold, model or scoring method was selected or changed based on initial outcomes.
This is a locally timestamped freeze, not a publicly registered preregistration.
