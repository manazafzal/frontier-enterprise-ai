import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeEvidence, verifyEnvelope } from '../../apps/evidence-interop.mjs';

export const PUBLIC_SKILLSBENCH_SHA =
  '54dbaff8fd8aae8a191dd734bcf8e9c8d088fb38d92e94088cc5453fd429205e';
const local = name => fileURLToPath(new URL(name, import.meta.url));

function input(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error('invalid_source_file');
  return readFileSync(path);
}

function digestSummary(format, bytes, options = {}) {
  const envelope = normalizeEvidence(format, bytes, options);
  if (!verifyEnvelope(envelope, format, bytes, options)) throw new Error('replay_mismatch');
  return { source: envelope.source, coverage: envelope.coverage,
    summary: envelope.summary, envelopeSha256: envelope.envelopeSha256,
    releaseAuthority: envelope.releaseAuthority };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, filename, expectedSha256] = process.argv.slice(2);
  if (mode === '--public-skillsbench' && filename) {
    console.log(JSON.stringify(digestSummary('skillsbench-selected', input(filename),
      { expectedSha256: PUBLIC_SKILLSBENCH_SHA }), null, 2));
  } else if (['nvidia-tier3', 'skillsbench-selected'].includes(mode) && filename) {
    console.log(JSON.stringify(normalizeEvidence(mode, input(filename), { expectedSha256 }), null, 2));
  } else if (!mode) {
    const fixtures = [
      ['nvidia-tier3', './fixtures/nvidia-canonical-shaped.json'],
      ['skillsbench-selected', './fixtures/skillsbench-shaped.jsonl'],
    ];
    const results = fixtures.map(([format, path]) => ({
      fixture: path,
      result: digestSummary(format, input(local(path))),
    }));
    console.log(JSON.stringify({
      scope: 'synthetic format controls only; not live evaluations',
      releaseAuthority: 'HOLD',
      fixtures: results,
    }, null, 2));
  } else {
    throw new Error('Usage: node replay.mjs [FORMAT FILE [EXPECTED_SHA256] | --public-skillsbench FILE]');
  }
}
