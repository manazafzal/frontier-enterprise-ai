export const plain = {
  aegis: [
    'Aegis — Stop an AI from doing the wrong thing',
    'Imagine an AI is allowed to issue a refund for $100. What if it changes ' +
      'the amount or recipient after approval? Aegis checks that the request ' +
      'still matches exactly what was approved.',
    'Try changing the amount after approval, then try an unchanged request.',
  ],
  aftermath: [
    'Aftermath — Avoid doing a task twice',
    'If a software system loses its reply while making a change, it may try ' +
      'again and accidentally repeat the work. Aftermath demonstrates how a ' +
      'safe retry or human review prevents duplicate effects.',
    'Simulate a lost reply and compare safe and unsafe retry behaviour.',
  ],
  blastradius: [
    'BlastRadius — Put limits on runaway AI',
    'An AI assistant can get stuck repeating a task or exceed a budget. This ' +
      'tool checks the number of steps, repeated actions and remaining ' +
      'allowance before proceeding.',
    'Change the budget and scenario to see when it stops.',
  ],
  'mcp-firewall': [
    'MCP Firewall — Control what an AI can access',
    'A business may allow an AI assistant to look up records but not contact ' +
      'outside systems or perform unauthorised actions. This tool demonstrates ' +
      'that boundary.',
    'Select a permitted or forbidden action.',
  ],
  quorum: [
    'Quorum — Require independent approval',
    'Some actions need approval from two different people. Quorum checks that ' +
      'one person cannot approve twice and whether the approvals are still ' +
      'valid.',
    'Try duplicate or expired approvals.',
  ],
  chronicle: [
    'Chronicle — Find the right answer from the right document',
    'Employees need correct answers from company policies, but not everyone ' +
      'should see confidential information or outdated rules. Chronicle looks ' +
      'up only the relevant permitted version.',
    'Change access or the query scenario to see whether it answers or stops.',
  ],
  temporalrag: [
    'TemporalRAG — See what a rule said at a particular time',
    'When a policy changes, you may need to know what was actually recorded ' +
      'at the time, not just the newest version. This tool compares the ' +
      'information available on two dates.',
    'Choose dates and compare the results.',
  ],
  covenant: [
    'Covenant — Track changed contract obligations',
    'Contracts often get amendments that change what suppliers must deliver. ' +
      'This application compares the applicable versions and flags conflicting ' +
      'duties for human review.',
    'Choose a version or conflicting clause.',
  ],
  decree: [
    'Decree — Explain how automated decisions use personal information',
    'When an organisation uses automation to make significant decisions about ' +
      'people, it may have disclosure obligations. This tool creates a draft ' +
      'inventory and shows when a change requires review.',
    'Change the sample decision or model details. This is not legal advice.',
  ],
  veritas: [
    'Veritas — Catch an incorrect invoice total',
    'Even a perfectly readable invoice can contain the wrong total. Veritas ' +
      'checks that the line items add up and that currencies agree, then flags ' +
      'discrepancies.',
    'Change the stated total or currency and compare it with the items.',
  ],
  sentinel: [
    'Sentinel — Check whether a new AI version is actually better',
    'A new AI version can improve overall accuracy but perform worse for a ' +
      'smaller group. This tool compares both versions and decides whether the ' +
      'upgrade should be blocked.',
    'Change the release limits or scenario to see the decision change.',
  ],
  veil: [
    'Veil — Check data before sharing it',
    'Before sharing a dataset, a company should check for private ' +
      'identifiers, near-duplicates and other possible leakage. This tool tests ' +
      'a synthetic example and routes risky data for review.',
    'Change the sample release conditions and examine the decision.',
  ],
  redteamos: [
    'RedTeamOS — Check AI safeguards after an update',
    'Changing a model or prompt can reopen weaknesses. This tool runs ' +
      'controlled mock safety checks and compares the old and new behaviour.',
    'Choose a safe test fixture to compare two configurations.',
  ],
  labelforge: [
    'LabelForge — Catch unreliable training labels',
    'People may disagree when labelling training examples. This tool measures ' +
      'agreement and identifies a batch that needs another review.',
    'Increase disagreement or noise and watch what gets flagged.',
  ],
  constellation: [
    'Constellation — Help reviewers prioritise suspicious transactions',
    'Risk teams cannot inspect every transaction. This tool ranks synthetic ' +
      'cases and compares how many meaningful cases can be reviewed with ' +
      'limited staff time.',
    'Adjust review capacity or costs, and compare results.',
  ],
  metertrace: [
    'MeterTrace — Stop double billing',
    'If a usage report arrives twice, a billing system should only charge ' +
      'once. This tool compares repeated messages, corrected usage and the ' +
      'provider statement.',
    'Change the retry count or statement units and see whether it reconciles.',
  ],
  inferenceops: [
    'InferenceOps — Allocate AI computing capacity fairly',
    'AI applications compete for computing resources. This tool simulates ' +
      'what happens under a power budget, comparing how many requests finish on ' +
      'time and whether tenants are treated fairly.',
    'Adjust the budget or scheduling policy. Results are modeled, not real hardware measurements.',
  ],
  fluxroute: [
    'FluxRoute — Choose an AI service within a budget',
    'If an AI service is slow or becomes unavailable, a system may choose ' +
      'another. This tool simulates selection, cost, failures and fallback ' +
      'while respecting constraints.',
    'Change the simulated outage or budget.',
  ],
  gridshift: [
    'GridShift — See whether an electricity forecast is safe to rely on',
    'A forecast can look accurate on average yet miss the most demanding ' +
      'hours. This tool evaluates held-out public Victorian demand-study ' +
      'results against a safety threshold.',
    'Change the acceptance threshold and inspect the failed peak coverage. It does not control an electricity grid.',
  ],
  finopsbrain: [
    'FinOpsBrain — Understand the true cost of an AI task',
    'An AI task costs more when it fails and repeats work. This tool ' +
      'simulates total spending per successful result, including retries and ' +
      'review.',
    'Adjust the simulated outage and review costs.',
  ],
  'lineage-guard': [
    'Lineage Guard — Stop bad data spreading',
    'If a business changes the format of incoming data, downstream systems ' +
      'can become wrong. This tool detects a broken feed, stops affected work ' +
      'and demonstrates controlled recovery.',
    'Choose a data problem and whether the repair is approved.',
  ],
  meridian: [
    'Meridian — Recognise matching records without merging the wrong people',
    'Different systems may spell the same supplier’s name differently. This ' +
      'tool scores similarities and asks for review when the match is ' +
      'uncertain.',
    'Change the example match or threshold and inspect the decision.',
  ],
  'surface-signal': [
    'Surface Signal — Flag uncertain product inspections',
    'A factory camera may produce blurry or badly lit images. This tool ' +
      'calculates features from a synthetic inspection image and decides when ' +
      'it is too uncertain to accept.',
    'Change the image condition and compare the quality decision.',
  ],
  harbor: [
    'Harbor — Prioritise warehouse orders under limited capacity',
    'If a warehouse loses capacity, not all orders can be completed. This ' +
      'tool compares a simple first-come approach with an exact constrained ' +
      'prioritisation.',
    'Reduce available capacity and see which orders can still be served.',
  ],
  linguatrace: [
    'LinguaTrace — Catch errors in translated information',
    'A translated document can sound fluent while changing a price, date or ' +
      'key term. This tool compares facts and terminology across sample ' +
      'languages.',
    'Choose a language and mutate a value to see which checks fail.',
  ],
  'evaluation-lab': [
    'Enterprise AI Evaluation Lab — Compare answer quality and safety',
    'A company choosing an AI system needs to know more than whether it ' +
      'usually answers correctly. This interactive study checks correctness, ' +
      'confidentiality and when to refuse.',
    'Select a comparison and examine the release decision.',
  ],
  'transformation-simulator': [
    'Enterprise Transformation — Run a safer approval workflow',
    'A purchase request can cross several departments and be changed or ' +
      'repeated. This tool simulates approval, execution and failure handling ' +
      'in one workflow.',
    'Change the scenario or requested amount and observe how the controls respond.',
  ],
  'adoption-intelligence': [
    'AI Adoption Intelligence — Measure whether AI actually helps',
    'A company wants to know whether AI saves time without reducing quality. ' +
      'This tool compares hypothetical matched tasks and cost per successful ' +
      'outcome.',
    'Change the assumptions. These are illustrative pairs, not a real-user trial.',
  ],
};
const explain = {
  BINDING_OR_REPLAY:
    'Blocked: the request no longer matches the approved action or has already been used.',
  FIXTURE_CONSUMED: 'Accepted: the unchanged approved request was processed once.',
  HOLD: 'Held for review: another approval or check is needed.',
  BLOCK: 'Blocked: the proposed change did not meet the required safety checks.',
  PASS: 'Passed the selected research checks.',
  ALLOW: 'Allowed in this controlled example.',
  MANUAL_HOLD: 'Held for human review: the safe next step cannot be verified.',
  NEEDS_REVIEW: 'Needs human review: the result is not sufficiently certain.',
  EGRESS_OR_TOOL: 'Blocked: this tool or destination is outside the allowed boundary.',
  DUPLICATE_REVIEWER: 'Blocked: the same person cannot provide a second independent approval.',
  APPROVED: 'Approved by the required independent reviewers.',
  BUDGET: 'Blocked: the action would exceed the configured budget.',
  CYCLE: 'Blocked: the action path repeats a previous step.',
};
export const plainResult = (x) => explain[x] || x;
