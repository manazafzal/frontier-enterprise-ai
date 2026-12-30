import { randomBytes } from 'node:crypto';
import { createAgentGateway, MCP_VERSION, META } from '../../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../../apps/agent-gateway-fixture.mjs';

// There is no draft capability in the upstream. Preserve that limitation.
export async function inspectTool(name, args = {}) {
  const fixture = createFixtureMcpUpstream();
  const gateway = createAgentGateway({
    identity: {
      tenant: 'fiction',
      actor: 'reviewer',
      allowedTools: ['catalog_lookup', 'send_report'],
      taints: [],
    },
    upstream: fixture.handle,
    store: { reserve: async () => ({ accepted: true, reason: 'RESERVED' }) },
    signer: { sign: async () => ({ fixture: true }) },
    approvalSecret: randomBytes(32).toString('hex'),
  });
  const rpc = (id, method, params) => gateway.handle({ jsonrpc: '2.0', id, method, params });
  await rpc(1, 'initialize', {
    protocolVersion: MCP_VERSION,
    capabilities: {},
    clientInfo: { name: 'fixture', version: '1' },
  });
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const result = await rpc(2, 'tools/call', { name, arguments: args });
  return {
    decision: result.result?._meta?.[META.decision]?.decision ?? result.error?.data?.decision,
    dispatches: fixture.dispatches,
  };
}
