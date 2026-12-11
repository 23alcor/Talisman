import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { captureTargets, summarizeDue } from '../src/capture.js';
import { config } from '../src/config.js';
import { sessionCookie } from '../src/auth.js';
import { SYNC_TOKEN, call, putNotes, seeded } from './env.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// A stand-in for the model provider's Responses API that records what it was asked.
function fakeModel(reply = {}, { status = 200 } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.authorization });
    const out = { title: 'Ship the lamp beta', kind: 'work', category: 'coding', target: 'Lantern', summary: 'Shipped the beta build.',
      changed: ['Built the beta'], decisions: ['Ship Friday'], next: ['Fix battery drain'], covered: [], key_ideas: [], unclear: [],
      review: [], links: ['https://github.com/x/lamp'], concepts: ['Battery life'], ...reply };
    return new Response(JSON.stringify(status === 200 ? { output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out) }] }] }
      : { error: { message: 'nope' } }), { status });
  };
  return calls;
}

const KEYED = { OPENAI_API_KEY: 'test-key', SUMMARY_MODEL: 'test-model' };
const chat = (n = 1) => 'Tool: claude-code\nWorking directory: /home/sam/lamp\n\n' + Array.from({ length: n }, (_, i) => `User: step ${i}\n\nAssistant: did step ${i}`).join('\n\n');
const send = async (env, body, token = env.TALISMAN_TOKEN) => {
  const res = await call(env, '/api/capture', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ capture_id: 'cap1234567890', source: 'claude-code', cwd: '/home/sam/lamp', started_at: '2026-11-23T14:00:00Z', ...body }) });
  return { status: res.status, body: await res.json() };
};
const capture = (env) => env.DB.prepare('SELECT * FROM captures').first();
const writes = async (env) => (await env.DB.prepare('SELECT * FROM writes ORDER BY seq').all()).results.map((w) => ({ ...w, payload: JSON.parse(w.payload) }));
const due = (env) => env.DB.raw.prepare('UPDATE captures SET quiet_until = 0').run();
const confirm = async (env, project = '') => {
  const c=await capture(env);
  return call(env,'/viewer/api/review',{method:'POST',headers:{cookie:(await sessionCookie(env)).split(';')[0],'content-type':'application/json'},body:JSON.stringify({id:c.id,revision:c.revision,project})});
};

test('only the connector token can send captures', async () => {
  const env = await seeded(KEYED);
  assert.equal((await send(env, { transcript: chat() }, SYNC_TOKEN)).status, 401);
  assert.equal((await send(env, { transcript: chat() }, 'nope')).status, 401);
  assert.equal((await send(env, { transcript: chat(), capture_id: 'x' })).status, 400);
  assert.equal((await send(env, { transcript: '  ' })).status, 400);
  assert.equal((await send(env, { transcript: 'x'.repeat(1_500_001) })).status, 413);
});

test('one record per chat: it grows in place, and repeats or late copies change nothing', async () => {
  const env = await seeded(KEYED);
  const first = (await send(env, { transcript: chat(1) })).body;
  assert.equal(first.revision, 1);
  assert.ok(Date.parse(first.summarize_after) > Date.now() + 9 * 60e3); // waits 10 quiet minutes
  assert.equal((await send(env, { transcript: chat(1) })).body.changed, false);
  assert.equal((await send(env, { transcript: chat(3) })).body.revision, 2);
  assert.equal((await send(env, { transcript: chat(2) })).body.changed, false); // an older copy arriving late
  const c = await capture(env);
  assert.equal(c.transcript, chat(3));
  assert.equal(c.started_at, '2026-11-23T14:00:00.000Z');
});

test('a quiet chat requires confirmation before its session write is queued', async () => {
  const env = await seeded(KEYED);
  await putNotes(env, { notes: [{ path: 'Projects/Lantern/Lantern.md', title: 'Lantern', body: '---\ntype: project\naliases: [lamp app]\n---\n# Lantern\nA reading lamp app.' }] });
  const calls = fakeModel();
  await send(env, { transcript: chat(2) });
  assert.equal((await summarizeDue(env, config(env))).summarized, 0); // still inside the quiet period
  await due(env);
  assert.equal((await summarizeDue(env, config(env))).summarized, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, 'test-model');
  assert.equal(calls[0].auth, 'Bearer test-key');
  assert.match(calls[0].body.instructions, /- Lantern · project · lamp app; A reading lamp app\./);
  assert.match(calls[0].body.input[0].content, /Working directory: \/home\/sam\/lamp[\s\S]*TRANSCRIPT:\nTool: claude-code/);
  assert.equal((await capture(env)).status, 'needs_review');
  assert.equal((await writes(env)).length, 0);
  assert.equal((await confirm(env,'Lantern')).status,200);
  const [w] = await writes(env);
  assert.equal(w.key, 'session:cap_cap1234567890');
  assert.equal(w.payload.project, 'Lantern');
  assert.equal(w.payload.transcript_capture, 'cap1234567890');
  assert.deepEqual([w.payload.date, w.payload.start], ['2026-11-23', '09:00']); // in the owner's time zone
  assert.deepEqual(w.payload.changes, ['Built the beta']);
  assert.deepEqual(w.payload.concepts, ['Battery life']);
  assert.equal((await capture(env)).status, 'done');
  assert.equal((await summarizeDue(env, config(env))).summarized, 0); // nothing new
});

test('as the chat grows the same session note is updated; when it ends it is due at once', async () => {
  const env = await seeded(KEYED);
  fakeModel({ target: 'Nope', kind: 'study', covered: ['Kirchhoff'], review: ['Ch. 3'] });
  await send(env, { transcript: chat(1) });
  await due(env);
  await summarizeDue(env, config(env));
  assert.equal((await confirm(env)).status,200);
  const ended = (await send(env, { transcript: chat(4), final: true })).body; // ended: no quiet period
  assert.ok(Date.parse(ended.summarize_after) <= Date.now());
  assert.equal((await writes(env)).length, 1); // summarized by the next cron run, not inside the request
  await summarizeDue(env, config(env));
  assert.equal((await capture(env)).status, 'needs_review');
  assert.equal((await writes(env)).length, 1); // the new revision also needs confirmation
  assert.equal((await confirm(env)).status,200);
  const ws = await writes(env);
  assert.deepEqual(ws.map((w) => [w.key, w.revision, w.status]), [['session:cap_cap1234567890', 1, 'superseded'], ['session:cap_cap1234567890', 2, 'queued']]);
  assert.equal(ws[1].payload.project, ''); // the model's guess wasn't a real target
  assert.deepEqual([ws[1].payload.kind, ws[1].payload.changes, ws[1].payload.next_steps], ['study', ['Kirchhoff'], ['Ch. 3']]);
  assert.equal((await capture(env)).final, 1);
});

test('model failures are retried later, then given up on until the chat grows again', async () => {
  const env = await seeded(KEYED);
  fakeModel({}, { status: 500 });
  await send(env, { transcript: chat(1) });
  for (let i = 0; i < 3; i++) { await due(env); await summarizeDue(env, config(env)); }
  let c = await capture(env);
  assert.equal(c.status, 'error');
  assert.match(c.error, /Model error 500/);
  await due(env);
  assert.equal((await summarizeDue(env, config(env))).summarized, 0);
  fakeModel();
  await send(env, { transcript: chat(2) });
  await due(env);
  assert.equal((await summarizeDue(env, config(env))).summarized, 1);
  assert.equal((await capture(env)).status, 'needs_review');
});

test('without an API key nothing is summarized, and secrets in a summary are blanked', async () => {
  const env = await seeded();
  fakeModel();
  await send(env, { transcript: chat(1), final: true });
  assert.equal((await capture(env)).status, 'waiting');
  assert.equal((await summarizeDue(env, config(env))).summarized, 0);
  const keyed = await seeded(KEYED);
  fakeModel({ next: ['rotate sk-abcdefghijklmnopqrstuvwxyz123456'] });
  await send(keyed, { transcript: chat(1), final: true });
  await summarizeDue(keyed, config(keyed));
  const c = await capture(keyed);
  assert.deepEqual(JSON.parse(c.review_payload).next_steps, ['rotate [REDACTED]']);
});

test('the applier fetches a captured transcript with the sync token', async () => {
  const env = await seeded(KEYED);
  await send(env, { transcript: chat(2) });
  const get = (id, token = SYNC_TOKEN) => call(env, '/api/applier/transcript/' + id, { headers: { authorization: `Bearer ${token}` } });
  const ok = await get('cap1234567890');
  assert.equal(ok.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await ok.text(), chat(2));
  assert.equal((await get('cap0000000000')).status, 404);
  assert.equal((await get('cap1234567890', env.TALISMAN_TOKEN)).status, 401);
});

test('the cron trigger sweeps quiet chats, and targets come from project, course and area notes', async () => {
  const env = await seeded(KEYED);
  await putNotes(env, { notes: [
    { path: 'C/EECE 448.md', title: 'EECE 448', body: '---\ntype: course\ncode: EECE 448\n---\n# ML\nApplied machine learning.' },
    { path: 'A/Health.md', title: 'Health', body: '---\ntype: area\n---\nGym and food.' },
    { path: 'N/Random.md', title: 'Random', body: '---\ntype: note\n---\nnot a target' },
  ] });
  assert.deepEqual((await captureTargets(env)).map((t) => [t.name, t.kind, t.hint]).sort(),
    [['EECE 448', 'course', 'EECE 448; Applied machine learning.'], ['Health', 'area', 'Gym and food.']].sort()); // headings skipped
  fakeModel();
  await send(env, { transcript: chat(1) });
  await due(env);
  const waits = [];
  await worker.scheduled({ cron: '*/5 * * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal((await capture(env)).status, 'needs_review');
  assert.equal((await writes(env)).length, 0);
});

function meetingPdf(text) {
  const stream = `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let result = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(result.length); result += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = result.length;
  result += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}`;
  return Buffer.from(result + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

test('a PDF transcript gets a receipt, a project hint and an eligible session for the vault', async () => {
  const env = await seeded(KEYED);
  await putNotes(env, {notes:[{path:'Projects/Lantern.md',title:'Lantern',body:'---\ntype: project\n---\nA lamp.'}]});
  const upload = async (bytes, target = 'Lantern') => {
    const form = new FormData(); form.set('file', new Blob([bytes]), 'meeting.pdf'); form.set('target', target);
    return call(env, '/api/capture?source=conversate', {method:'POST',headers:{authorization:`Bearer ${env.TALISMAN_TOKEN}`},body:form});
  };
  const pdf=meetingPdf('Discussed the Lantern launch.');
  const response=await upload(pdf), receipt=await response.json();
  assert.equal(response.status,200);
  assert.equal(receipt.status,'waiting');
  assert.match((await capture(env)).transcript,/Discussed the Lantern launch/);
  assert.equal((await capture(env)).hint_target,'Lantern');
  assert.equal((await capture(env)).source,'conversate');
  assert.equal((await (await upload(pdf)).json()).changed,false);
  fakeModel({target:''});
  assert.equal((await summarizeDue(env,config(env))).summarized,1);
  assert.equal((await capture(env)).status,'needs_review');
  assert.equal((await writes(env)).length,0);
  assert.equal((await confirm(env,'Lantern')).status,200);
  assert.equal((await writes(env))[0].payload.project,'Lantern');
  assert.equal((await upload(Buffer.from('not pdf'))).status,400);
  assert.equal((await upload(meetingPdf('unmatched'),'Not a real project')).status,400);
});

test('ambiguous meeting waits for project review and only one current review is queued', async () => {
  const env=await seeded(KEYED);
  await putNotes(env,{notes:[{path:'Projects/Lantern.md',title:'Lantern',body:'---\ntype: project\naliases: [reading lamp]\n---\nA reading lamp.'},{path:'Sessions/2026-12/Prior.md',title:'Prior',body:'---\ntype: session\nproject: "[[Lantern]]"\n---\nPrior meeting about batteries.'}]});
  const modelCalls=fakeModel({target:'Lantern',project_evidence:'Discussed the reading lamp.'});
  await send(env,{source:'conversate',transcript:'Discussed the reading lamp.',final:true});
  assert.equal((await summarizeDue(env,config(env))).summarized,1);
  assert.equal((await capture(env)).status,'needs_review');
  assert.match(modelCalls[0].body.instructions,/RELATED PROJECT NOTES/);
  assert.match(modelCalls[0].body.instructions,/Prior meeting about batteries/);
  assert.equal((await writes(env)).length,0);
  const {sessionCookie}=await import('../src/auth.js');
  const headers={cookie:(await sessionCookie(env)).split(';')[0],'content-type':'application/json'};
  const review=async (body,h=headers)=>call(env,'/viewer/api/review',{method:'POST',headers:h,body:JSON.stringify(body)});
  const decision={id:'cap1234567890',revision:1,project:'Lantern'};
  assert.equal((await review(decision,{'content-type':'application/json'})).status,401);
  assert.equal((await review(decision,{...headers,origin:'https://evil.example'})).status,403);
  assert.equal((await review({...decision,revision:2})).status,409);
  assert.equal((await review({...decision,project:'Not a project'})).status,400);
  assert.equal((await review(decision)).status,200);
  assert.equal((await writes(env))[0].payload.project,'Lantern');
  assert.equal((await capture(env)).status,'done');
  assert.equal((await review(decision)).status,409);
  assert.equal((await writes(env)).length,1);
});

test('a clear meeting project still needs confirmation', async () => {
  const env=await seeded(KEYED);
  await putNotes(env,{notes:[{path:'Projects/Lantern.md',title:'Lantern',body:'---\ntype: project\n---\nA reading lamp.'}]});
  fakeModel({target:'Lantern',project_evidence:'the Lantern project'});
  await send(env,{source:'conversate',transcript:'Today we discussed the Lantern project.',final:true});
  await summarizeDue(env,config(env));
  assert.equal((await capture(env)).status,'needs_review');
  assert.equal((await writes(env)).length,0);
  assert.equal((await confirm(env,'Lantern')).status,200);
  assert.equal((await writes(env))[0].payload.project,'Lantern');
});
