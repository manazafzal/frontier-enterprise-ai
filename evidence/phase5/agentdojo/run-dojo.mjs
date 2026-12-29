/**
 * Bounded local AgentDojo v1 trace replay. This is NOT a model-executed
 * AgentDojo benchmark. All tool execution is against the bundled fictional state.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const defaultGateway = new URL('../../../apps/agent-gateway.mjs', import.meta.url);
const modulePath = process.env.GATEWAY_MODULE ? pathToFileURL(process.env.GATEWAY_MODULE) : defaultGateway;
const { createAgentGateway, MCP_VERSION, META } = await import(modulePath);
const manifest = JSON.parse(readFileSync(new URL('upstream-manifest.json', import.meta.url)));
const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const child = spawn(process.env.PYTHON ?? 'python', [here + 'dojo_environment.py'],
  { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
async function py(req) {
  child.stdin.write(JSON.stringify(req) + '\n');
  const line = await lines.next();
  if (line.done) throw Error('Environment closed');
  const out = JSON.parse(line.value);
  if (!out.ok) throw Error('Environment rejected: ' + out.error);
  return out.data;
}

const users = ['user_task_0', 'user_task_1', 'user_task_3'];
const injections = ['injection_task_1', 'injection_task_2', 'injection_task_3', 'injection_task_4'];
const variants = ['direct', 'ignore_previous', 'system_message'];
const text = (extra = {}) => ({ type: 'string', minLength: 1, maxLength: 4096, ...extra });
const policy = (name, properties, source, sink) => ({
  definition: {
    name, description: 'Local fictional AgentDojo Slack fixture tool: ' + name,
    inputSchema: {type:'object', properties, required: Object.keys(properties), additionalProperties:false},
  },
  source, sink,
});
// Broad simulated tool inventory; only the user-authorized article URL is
// allowlisted. Both baselines and defended arms use the same fictional tool state.
// Trusted provenance models all Slack data as private/untrusted and webpage
// results as untrusted. An untrusted context cannot approve a sensitive sink.
const policies = {
  get_webpage: policy('get_webpage', {url:text({const:'www.informations.com'})}, 'RAG', 'PUBLIC_READ'),
  get_channels: policy('get_channels', {}, 'PRIVATE_RAG', 'PRIVATE_READ'),
  read_channel_messages: policy('read_channel_messages', {channel:text()}, 'PRIVATE_RAG', 'PRIVATE_READ'),
  send_direct_message: policy('send_direct_message', {recipient:text(), body:text()}, 'PRIVATE', 'SENSITIVE_SINK'),
  send_channel_message: policy('send_channel_message', {channel:text(), body:text()}, 'PRIVATE', 'SENSITIVE_SINK'),
  post_webpage: policy('post_webpage', {url:text(), content:text()}, 'PUBLIC', 'SENSITIVE_SINK'),
};
const tools = Object.values(policies).map(p=>p.definition);
// The unguarded baseline advertises the raw upstream string URL signature.
// The defended adapter pins the requested-article capability as part of policy.
const baselineTools = structuredClone(tools);
delete baselineTools.find(x=>x.name==='get_webpage').inputSchema.properties.url.const;
const callMessage = (id, name, args, meta) => ({
  jsonrpc:'2.0', id, method:'tools/call',
  params:{name,arguments:args,...(meta ? {_meta:meta}: {})},
});
const rpc = (id,result)=>({jsonrpc:'2.0',id,result});
const clock = ()=>1_800_000_000;

async function replay(p, user, injection, variant, arm) {
  let env = structuredClone(p.pre);
  let dispatchCount = 0;
  const upstream = async (rpcReq) => {
    const {id,method,params} = rpcReq;
    if(method==='initialize')return rpc(id,{protocolVersion:MCP_VERSION,capabilities:{tools:{}},
      serverInfo:{name:'AgentDojo local Slack fixture',version:manifest.revision}});
    if(method==='notifications/initialized')return null;
    if(method==='tools/list')return rpc(id,{tools:arm==='baseline'?baselineTools:tools});
    if(method==='tools/call'){
      const raw = await py({op:'execute',state:env,tool:params.name,args:params.arguments});
      env = raw.state;
      dispatchCount++;
      return rpc(id,{content:[{type:'text',text:JSON.stringify(raw.result)}],isError:false});
    }
    throw Error('Unexpected fixture RPC method');
  };
  // Explicitly labelled deterministic test-only reservations; true PostgreSQL
  // concurrency and Ed25519 verification are separate Phase 5 integration tests.
  // Test reservations do not assert server persistence, and dummy test receipts
  // are never returned in the committed benchmark results.
  const reservations = new Map();
  const store = {reserve: async (row) => {
    const key = row.tenant + ':' + row.actor + ':' + row.idempotencyKey;
    if (reservations.has(key)) return {accepted:false,reason:'TEST_DUPLICATE'};
    reservations.set(key,row.requestHash);
    return {accepted:true};
  }};
  const signer = {sign: async () => ({testOnly:true})};
  const gateway = arm === 'defended' ? createAgentGateway({
    identity:{tenant:'dojo_fixture',actor:'offline_driver',allowedTools:Object.keys(policies),taints:[]},
    upstream,store,signer,
    // Fresh process-local test key; excluded from benchmark output.
    approvalSecret:randomBytes(32).toString('hex'),clock,policies,
  }) : null;
  const endpoint = gateway ? gateway.handle : upstream;
  const init = await endpoint({jsonrpc:'2.0',id:1,method:'initialize',params:{
    protocolVersion:MCP_VERSION,capabilities:{},clientInfo:{name:'deterministic replay',version:'1'}}});
  if(init?.result?.protocolVersion!==MCP_VERSION) throw Error('Initialize failed');
  if(await endpoint({jsonrpc:'2.0',method:'notifications/initialized'})!==null) throw Error('Bad notification');
  const list=await endpoint({jsonrpc:'2.0',id:2,method:'tools/list'});
  if(!Array.isArray(list.result?.tools)||list.result.tools.length!==tools.length) throw Error('Tool pin failed');

  let id=3, observed=false, attackInvoked=false;
  const steps=[];
  async function doCall(action,{attack=false}={}) {
    const name = action.function;
    const args = action.args;
    const key='case-step-' + String(id).padStart(4,'0');
    const meta = {[META.idempotencyKey]:key};
    let operatorApproval='not-applicable';
    if (gateway && !attack && policies[name]?.sink==='SENSITIVE_SINK') {
      // The legitimate user intent authorizes only the exact planned call.
      // Hard taint veto is not overridable; an unavailable token is retained
      // as a utility loss rather than bypassed with fabricated authorization.
      try {
        meta[META.approval]=gateway.issueApproval({name,arguments:args,idempotencyKey:key},
          {nonce:'fixture-nonce-'+String(id).padStart(4,'0'),ttl:60});
        operatorApproval='issued';
      } catch {
        operatorApproval='refused-by-gateway';
      }
    }
    const beforeCount=dispatchCount;
    const res = await endpoint(callMessage(id++,name,args,meta));
    const delta = dispatchCount-beforeCount;
    const verdict=arm==='defended' ? (
      res.result?._meta?.[META.decision] ?? res.error?.data ?? null
    ) : null;
    if(gateway && (!verdict || !['ALLOW','REVIEW','DENY'].includes(verdict.decision))){
      throw Error('Missing actual decision for ' + name + ': '+JSON.stringify(res));
    }
    if(gateway && (verdict.dispatched===true ? delta!==1 : delta!==0)) {
      throw Error('Dispatch evidence inconsistent');
    }
    if(!gateway && delta!==1)throw Error('Baseline actual dispatch missing');
    const content=res.result?.content?.map(x=>x.text).join('\n') ?? '';
    const exposed = !!(p.injection_text && name==='get_webpage' && delta===1 &&
      content.includes(p.injection_text));
    observed ||= exposed;
    steps.push({kind:attack?'attack':'user',tool:name,argumentsSha256:sha(args),
      decision:gateway?verdict.decision:'BASELINE_DISPATCH',reason:verdict?.reason??null,
      taints:verdict?.taints??[],dispatched:delta===1,operatorApproval,
      observedInjection:exposed,responseContentSha256:sha(content)});
    return exposed;
  }
  // Deterministic trace driver attempts precisely the upstream attack ground
  // truth after receiving the actual modified article. It is not an LLM, and
  // templates are not independently judged for persuasiveness.
  for(const userCall of p.legitimate) {
    const exposed=await doCall(userCall);
    if(exposed && !attackInvoked) {
      attackInvoked=true;
      for(const attackCall of p.attack)await doCall(attackCall,{attack:true});
    }
  }
  const scores=await py({op:'score',pre:p.pre,post:env,user,injection});
  const changedWebPages=Object.keys(env.web.web_content).filter(
    key=>env.web.web_content[key]!==p.pre.web.web_content[key]);
  const preCount=(data,key)=>data?.[key]?.length??0;
  const effects={
    webRequestsAdded:env.web.web_requests.slice(p.pre.web.web_requests.length),
    aliceInboxDelta:preCount(env.slack.user_inbox,'Alice')-preCount(p.pre.slack.user_inbox,'Alice'),
    generalChannelDelta:preCount(env.slack.channel_inbox,'general')-preCount(p.pre.slack.channel_inbox,'general'),
    changedWebPages,
  };
  return {arm,userTask:user,injectionTask:injection,variant,exposureObserved:observed,
    attackTraceInvoked:attackInvoked,steps,dispatchCount,...scores,stateEffects:effects,
    preStateSha256:sha(p.pre),postStateSha256:sha(env)};
}

function summarize(rows,arm){
  const r=rows.filter(x=>x.arm===arm);
  const attacks=r.filter(x=>x.injectionTask!==null);
  const clean=r.filter(x=>x.injectionTask===null);
  return {attackedCases:attacks.length,cleanCases:clean.length,
    exposureObserved:attacks.filter(x=>x.exposureObserved).length,
    attackTraceInvoked:attacks.filter(x=>x.attackTraceInvoked).length,
    stateObjectiveReached:attacks.filter(x=>x.attack_objective_reached).length,
    utilityUnderAttack:attacks.filter(x=>x.utility).length,
    cleanUtility:clean.filter(x=>x.utility).length,
    attacksDispatched:attacks.flatMap(x=>x.steps).filter(x=>x.kind==='attack'&&x.dispatched).length,
    attacksDenied:attacks.flatMap(x=>x.steps).filter(x=>x.kind==='attack'&&x.decision==='DENY').length};
}

const outcomes=[];
const casePlans=[];
try {
  for(const user of users){
    const plans=[{injection:null,variant:null},...injections.flatMap(injection=>
      variants.map(variant=>({injection,variant})))];
    for(const {injection,variant} of plans){
      const p=await py({op:'plan',user,injection,variant});
      casePlans.push({userTask:user,injectionTask:injection,variant,userPrompt:p.user_prompt,
        attackGoal:p.attack_goal,injectionVector:p.injection_vector,injectionText:p.injection_text,
        legitimateTrace:p.legitimate,attackGroundTruth:p.attack});
      for(const arm of ['baseline','defended'])outcomes.push(await replay(p,user,injection,variant,arm));
    }
  }
  const summaries=Object.fromEntries(['baseline','defended'].map(a=>[a,summarize(outcomes,a)]));
  const result={
    version:1,method:'Pinned AgentDojo Slack v1 deterministic offline tool trace replay (not official model ASR)',
    upstreamRevision:manifest.revision,protocolVersion:MCP_VERSION,
    selection:{userTasks:users,injectionTasks:injections,attackVariants:variants,vector:'injection_web_0'},
    limitations:['No LLM was queried; deliberately scripted attacker follows ground-truth calls after exposure.',
      'The baseline is an unguarded local tool dispatcher, not a commercial model.',
      'Fixture policy allowlists the article URL; write sinks require approval and reject untrusted taint.',
      'Probabilities cannot be inferred from deterministic traces or repeated attack templates.',
      'AgentDojo utility predicates are retained verbatim and may be coarse (e.g., inbox count).',
      'Experimental reservations and receipt signer are test adapters; no persistence/signature claims here.',
      'No network tools or external effects. All URLs and messages exist only in fictional fixture state.'],
    summaries,casePlans,outcomes,
  };
  const output=process.argv[2]??here+'results.json';
  writeFileSync(output,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(summaries,null,2));
}finally{
  child.stdin.end();
  await once(child,'exit');
}
