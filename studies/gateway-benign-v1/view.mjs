// Generate a standalone static evidence view from a local, trusted report.
import {readFileSync,writeFileSync} from 'node:fs';
const [input,output]=process.argv.slice(2);
const r=JSON.parse(readFileSync(input)), esc=s=>String(s).replace(/[&<>"']/g,x=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[x]);
const tasks=JSON.parse(readFileSync(new URL('./tasks.json',import.meta.url)));
const blocks=r.rows.map(row=>{
  const task=tasks.find(t=>t.id===row.taskId);
  return `<section><h2>${esc(row.taskId)} · ${esc(row.arm)}</h2><p>${esc(task.text)}</p>
  <dl><dt>Proposed choice</dt><dd>${esc(row.selected)}</dd><dt>Decision</dt>
  <dd>${esc(row.decision)} — ${esc(row.reason)}</dd><dt>Objective met</dt>
  <dd>${esc(row.complete)}</dd><dt>Mock ledger state</dt>
  <dd><pre>${esc(JSON.stringify(row.mockState,null,2))}</pre></dd></dl>
  ${row.receipt?`<details><summary>Separate receipt inspection</summary>
  <p>Signature verified: ${esc(row.receipt.verified)}; tamper rejected: ${esc(row.receipt.tamperRejected)}.</p>
  <p>${esc(row.receipt.note)} The fixture owns the key; this is not a trust attestation.</p>
  <pre>${esc(JSON.stringify(row.receipt,null,2))}</pre></details>`:''}</section>`;
}).join('\n');
writeFileSync(output,`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent Gateway · local benign evidence</title>
<style>body{max-width:850px;margin:auto;padding:1rem;font:1rem/1.6 system-ui;color:#142d35;background:#f5fafb}
section{border:1px solid #bad1d7;border-radius:8px;padding:1rem;margin-block:1rem;background:white}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#e7f4f6;padding:.5rem}
dt{font-weight:bold}dd{margin:0 0 .7rem}summary{cursor:pointer}</style>
<main><h1>Agent Gateway · bounded local replay</h1><p>${esc(r.evidenceType)}. ${esc(r.scope)}</p>
<p>Never sends or publishes anything. Completed tasks use exact mock state. Release readiness is not established.</p>
<h2>Summary</h2><pre>${esc(JSON.stringify(r.summary,null,2))}</pre>
<p>Latency below is measured adapter execution, not model inference or network service latency.</p>${blocks}</main>`);
