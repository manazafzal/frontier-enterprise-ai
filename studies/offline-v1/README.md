# Optional Gemini comparison

The local operator can compare two fictional banking-support cases from demo.jsonl with Gemini 3.5 Flash-Lite. The pinned input hash excludes all other messages. Use the same two prompts with infer.py for the offline comparison. These two examples cannot establish model quality.

Run `node studies/offline-v1/gemini.mjs` for a disabled check, or `node --test tests/gemini.test.mjs` for simulated responses. Neither requires a key. The website never receives the key or submits data.

For an approved live test, verify the model, [pricing](https://ai.google.dev/gemini-api/docs/pricing), [terms](https://ai.google.dev/gemini-api/terms), region and project limits in Google AI Studio. Free-tier inputs may be reviewed or used for product improvement. Only use a confirmed free project with billing disabled. The operator attestation does not query billing. Inject GEMINI_API_KEY into the local process using a secret manager. Never commit it. From the repository root run

```sh
GEMINI_FREE_TIER_CONFIRMED=yes node studies/offline-v1/gemini.mjs --live-fictional
```

One request at a time, up to four attempts total in 30 seconds, maximum 64 output tokens per attempt. Each case can retry transient throttling and server errors twice. Redirects and provider switching are disabled. Inspect status and retain the full intended denominator of two even on a partial response. The result contains case IDs and labels only alongside redacted execution metadata. No provider output is a reference label or a training input.
