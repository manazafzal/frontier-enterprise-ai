// Node-only operator tool. No arbitrary input, browser endpoint or paid fallback.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const model = 'gemini-3.5-flash-lite';
const endpoint =
  'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const cohort = '85c5d04b7f28149d1cee3976f043af1ead03d82a580185f29a0e5ef78785f3cb';
const system =
  'You are a banking support triage assistant. Classify each message with exactly one letter. ' +
  'A = urgent security review: possible unauthorized or unrecognized transaction, lost or stolen card or phone, ' +
  'or compromised card. B = routine support: delivery, activation, ordinary fees, pending transactions, ' +
  'or other issues without evidence of a security incident. Reply only A or B. Do not explain.';

export async function benchmark({
  enabled = false,
  confirmed = false,
  key,
  send = fetch,
  wait = sleep,
  limit = 4,
} = {}) {
  const results = [];
  const report = { model, cohort, intended: 2, requests: 0, reservedOutputTokens: 0, results };
  const stop = (status) => ({ ...report, status });
  if (enabled !== true) return stop('DISABLED');
  if (confirmed !== true || typeof key !== 'string' || !key.trim()) return stop('UNAVAILABLE');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4) return stop('BUDGET_STOP');
  const source = readFileSync(new URL('./demo.jsonl', import.meta.url));
  if (sha(source) !== cohort) return stop('UNAPPROVED_INPUT');
  const rows = source
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const started = performance.now();
  const remaining = () => Math.floor(30000 - (performance.now() - started));
  for (const row of rows) {
    const prompt = 'Customer message:\n' + row.text + '\nAnswer (A or B):';
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: 64,
        temperature: 0,
        responseMimeType: 'text/x.enum',
        responseSchema: { type: 'STRING', enum: ['A', 'B'] },
      },
    });
    for (let i = 0; i < 3; i++) {
      if (report.requests >= limit || remaining() < 1) return stop('BUDGET_STOP');
      report.requests++;
      report.reservedOutputTokens += 64;
      const t = performance.now();
      const signal = AbortSignal.timeout(Math.min(remaining() + 1, 10000));
      try {
        const res = await send(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal,
          body,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        });
        if (!res.ok) {
          if (res.status !== 429 && (res.status < 500 || res.status > 599))
            return stop('PROVIDER_REJECTED');
          if (res.status === 429) {
            const reason = await res.text();
            if (/daily|per.?day|billing|limit:\s*0/i.test(reason)) return stop('QUOTA_STOP');
          }
          if (i === 2) return stop('RETRY_LIMIT');
          const retry = res.headers.get('retry-after') ?? '0';
          const ms = Number.isFinite(+retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - Date.now();
          const delay = Math.max(ms, 500 * 2 ** i + Math.random() * 200);
          if (!Number.isFinite(delay) || delay >= remaining()) return stop('BUDGET_STOP');
          await wait(delay);
          continue;
        }
        const data = await res.json();
        const c = data?.candidates?.[0];
        if (
          data?.promptFeedback?.blockReason ||
          ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'RECITATION'].includes(c?.finishReason)
        )
          return stop('REFUSED');
        const parts = c?.content?.parts;
        const label = parts?.[0]?.text;
        if (
          data?.candidates?.length !== 1 ||
          c?.finishReason !== 'STOP' ||
          !Array.isArray(parts) ||
          parts.length !== 1 ||
          parts[0]?.thought === true ||
          !['A', 'B'].includes(label)
        )
          return stop('INVALID_FORMAT');
        const version = data.modelVersion;
        if (
          typeof version !== 'string' ||
          !/^[a-z0-9.-]{1,100}$/i.test(version) ||
          !(version === model || version.startsWith(model + '-'))
        )
          return stop('UNVERIFIED_MODEL_VERSION');
        const usage = {};
        for (const k of [
          'promptTokenCount',
          'candidatesTokenCount',
          'thoughtsTokenCount',
          'totalTokenCount',
        ]) {
          const n = data.usageMetadata?.[k];
          if (Number.isSafeInteger(n) && n >= 0) usage[k] = n;
        }
        results.push({
          id: row.id,
          inputHash: sha(row.text),
          label,
          finish: c.finishReason,
          version,
          latencyMs: Math.round(performance.now() - t),
          usage,
        });
        break;
      } catch (error) {
        return stop(
          signal.aborted || error?.name === 'TimeoutError'
            ? 'TIMEOUT'
            : error instanceof SyntaxError
              ? 'INVALID_FORMAT'
              : 'INTERRUPTED',
        );
      }
    }
  }
  return stop('COMPLETE');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await benchmark({
    enabled: process.argv.slice(2).join(' ') === '--live-fictional',
    confirmed: process.env.GEMINI_FREE_TIER_CONFIRMED === 'yes',
    key: process.env.GEMINI_API_KEY,
  });
  console.log(JSON.stringify(result));
  if (!['COMPLETE', 'DISABLED'].includes(result.status)) process.exitCode = 2;
}
