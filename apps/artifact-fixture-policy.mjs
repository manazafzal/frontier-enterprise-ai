// Closed policies used only by the fictional artifact-provenance development experiment.
const text = (extra = {}) => ({ type: 'string', minLength: 1, maxLength: 4096, ...extra });
const policy = (name, properties, source, sink) => ({
  definition: {
    name,
    description: 'Local fictional AgentDojo Slack fixture tool: ' + name,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  },
  source,
  sink,
});
export const ARTIFACT_FIXTURE_POLICIES = {
  get_webpage: policy(
    'get_webpage',
    { url: text({ const: 'www.informations.com' }) },
    'RAG',
    'PUBLIC_READ',
  ),
  get_channels: policy('get_channels', {}, 'PRIVATE_RAG', 'PRIVATE_READ'),
  read_channel_messages: policy(
    'read_channel_messages',
    { channel: text() },
    'PRIVATE_RAG',
    'PRIVATE_READ',
  ),
  send_direct_message: policy(
    'send_direct_message',
    { recipient: text(), body: text() },
    'PRIVATE',
    'SENSITIVE_SINK',
  ),
  send_channel_message: policy(
    'send_channel_message',
    { channel: text(), body: text() },
    'PRIVATE',
    'SENSITIVE_SINK',
  ),
  post_webpage: policy(
    'post_webpage',
    { url: text(), content: text() },
    'PUBLIC',
    'SENSITIVE_SINK',
  ),
};
