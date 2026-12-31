// A completed calculation, a signed record and a durable write are separate facts.
export function provenance(app, input, output, sources, receipt, store) {
  const source = app === 'gridshift-live' ? 'PUBLIC_ARCHIVE'
    : app === 'filingverifier' ? input.mode === 'fixture' ? 'SYNTHETIC_FIXTURE'
      : output.provenance?.status === 'UNAVAILABLE' ? 'UNAVAILABLE'
      : sources.some(x => x.status === 'CACHED LIVE') ? 'CACHED_API' : 'LIVE_API'
    : app === 'ledgertrace' ? output.details?.provenance === 'BUNDLED FIXTURE'
      ? 'SYNTHETIC_FIXTURE' : 'USER_INPUT'
    : app === 'causalguard' ? Array.isArray(input.rows) ? 'USER_INPUT' : 'SYNTHETIC_FIXTURE'
    : 'SEE_RESULT';
  return {
    computeState: 'IN_MEMORY',
    inputSource: source,
    contextSources: [...new Set(sources.map(x => x.status))],
    receiptPersistence: store?.kind === 'LOCAL EPHEMERAL' ? 'EPHEMERAL'
      : receipt.persisted ? 'WRITE_ACKNOWLEDGED' : 'UNCONFIRMED',
    signing: receipt.signature ? 'SIGNED' : 'UNSIGNED',
    traceId: receipt.id,
    kid: receipt.kid ?? null,
  };
}
