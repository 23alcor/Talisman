import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyHash, enqueueModel, managerStatus } from '../src/manager.js';
import { config } from '../src/config.js';
import { summarizeDue } from '../src/capture.js';
import { call, seeded, tool, putNotes, rpc, SYNC_TOKEN } from './env.mjs';

const TOKEN = 'local-manager-test-token';
const INSTANCE = '00000000-0000-0000-0000-000000000001';
const EXTRA = { MANAGER_TOKEN: TOKEN, MANAGER_REQUIRED: 'true', MANAGER_WAIT_MS: '0' };
const api = (env, path, body, token = TOKEN) => call(env, '/api/manager/' + path, {
  method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const heartbeat = (env, extra = {}) => api(env, 'heartbeat', { instance: INSTANCE, ready: true, host: 'test Mac', model: 'local', ...extra });
const claim = async (env) => (await (await api(env, 'claim', { instance: INSTANCE })).json()).job;
const done = (env, job, result, extra = {}) => api(env, 'done', { instance: INSTANCE, id: job.id, lease: job.lease, result, ...extra });

test('Mac required: reads, writes and captures fail closed; discovery and maintenance still work', async () => {
  const env = await seeded(EXTRA);
  for (const [name, args] of [['read_note', { path: 'Lantern' }], ['log_session', { title: 'Test', summary: 'Test session' }]]) {
    assert.match((await tool(env, name, args)).error, /offline or its local model is not ready/);
  }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM writes').first('n'), 0);
  const capture = await call(env, '/api/capture', { method: 'POST', headers: { authorization: `Bearer ${env.TALISMAN_TOKEN}` }, body: JSON.stringify({ capture_id: '12345678', transcript: 'example' }) });
  assert.equal(capture.status, 503);
  assert.equal((await rpc(env, 'tools/list')).status, 200);
  assert.equal((await putNotes(env, { notes: [] })).status, 200);
  await heartbeat(env, { ready: false });
  assert.equal((await managerStatus(env)).online, false);
  await heartbeat(env);
  assert.equal((await tool(env, 'read_note', { path: 'Lantern' })).data.title, 'Lantern');
  const state = JSON.parse(await env.DB.prepare("SELECT value FROM meta WHERE key='manager'").first('value'));
  state.seen -= 31_000;
  await env.DB.prepare("UPDATE meta SET value=?1 WHERE key='manager'").bind(JSON.stringify(state)).run();
  assert.match((await tool(env, 'list_notes')).error, /unavailable/);
});

test('manager credential is separate, snapshots redact secrets, only one live instance can claim', async () => {
  const env = await seeded(EXTRA);
  assert.equal((await api(env, 'notes', undefined, SYNC_TOKEN)).status, 401);
  assert.equal((await api(env, 'notes', undefined, env.TALISMAN_TOKEN)).status, 401);
  await putNotes(env, { notes: [{ path: 'Secret.md', body: 'Token sk-abcdefghijklmnopqrstuvwxyz012345 <private>private text</private>' }] });
  const notes = await (await api(env, 'notes')).json();
  assert.ok(notes.notes.find((n) => n.path === 'Secret.md').body.includes('[REDACTED]'));
  assert.ok(!JSON.stringify(notes).includes('private text'));
  await heartbeat(env);
  assert.equal((await heartbeat(env, { instance: '00000000-0000-0000-0000-000000000002' })).status, 409);
});

test('resumable context jobs validate leases and exact current source excerpts', async () => {
  const env = await seeded(EXTRA);
  await heartbeat(env);
  const pending = (await tool(env, 'get_context', { query: 'What does Lantern do?', tag: 'Lantern' })).data;
  assert.equal(pending.status, 'pending');
  const job = await claim(env);
  assert.equal(job.kind, 'context');
  assert.equal(await claim(env), null);
  assert.equal((await done(env, job, {}, { lease: 'wrong' })).status, 409);
  const note = await env.DB.prepare("SELECT * FROM notes WHERE title='Lantern'").first();
  const result = { status: 'found', tag: note.path, cursor: note.path, sources: [{ path: note.path, hash: await bodyHash(note.body), excerpt: 'A reading lamp app.' }] };
  assert.equal((await done(env, job, { ...result, sources: [{ ...result.sources[0], excerpt: 'invented evidence' }] })).status, 409);
  assert.equal((await done(env, job, result)).status, 200);
  assert.equal((await tool(env, 'get_context', { request_id: pending.request_id })).data.status, 'found');
  await putNotes(env, { notes: [{ ...note, body: note.body + '\nNew decision.' }] });
  assert.equal((await tool(env, 'get_context', { request_id: pending.request_id })).data.status, 'stale');
});

test('summary jobs cannot be read as context and malformed summaries are refused', async () => {
  const env = await seeded(EXTRA);
  await heartbeat(env);
  const id = await enqueueModel(env, 'summary', { schema: { type: 'object', required: ['summary'], properties: { summary: { type: 'string' } } } });
  assert.match((await tool(env, 'get_context', { request_id: id })).error, /Unknown context/);
  const job = await claim(env);
  assert.equal((await done(env, job, { summary: 42 })).status, 400);
  assert.equal((await done(env, job, { summary: 'Valid' })).status, 200);
});

test('local capture summaries wait for Mac readiness without consuming attempts', async () => {
  const env = await seeded({ ...EXTRA, SUMMARY_PROVIDER: 'local' });
  assert.deepEqual(await summarizeDue(env, config(env)), { summarized: 0, reason: 'local manager offline' });
});

test('a local capture summary waits for confirmation after the Mac job', async () => {
  const env = await seeded({ ...EXTRA, SUMMARY_PROVIDER: 'local', MANAGER_SUMMARY_WAIT_MS: '3000' });
  await heartbeat(env);
  await call(env, '/api/capture', { method: 'POST', headers: { authorization: `Bearer ${env.TALISMAN_TOKEN}` },
    body: JSON.stringify({ capture_id: 'local-summary-test', source: 'codex', transcript: 'User: fix deployment. Assistant: fixed deploy.sh and verified it.', final: true }) });
  const pending = summarizeDue(env, config(env));
  let job;
  for (let i = 0; i < 20 && !job; i++) { await new Promise((r) => setTimeout(r, 5)); job = await claim(env); }
  assert.equal(job.kind, 'summary');
  const result = { title: 'Fix deployment', kind: 'work', category: 'coding', target: '', project_evidence: '', summary: 'Fixed deployment.',
    changed: ['Fixed deploy.sh'], decisions: [], next: [], covered: [], key_ideas: [], unclear: [], review: [], links: [], concepts: [] };
  assert.equal((await done(env, job, result)).status, 200);
  assert.equal((await pending).summarized, 1);
  const row = await env.DB.prepare("SELECT status, review_payload FROM captures WHERE id='local-summary-test'").first();
  assert.equal(row.status, 'needs_review');
  assert.equal(JSON.parse(row.review_payload).summary, 'Fixed deployment.');
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM writes WHERE kind='session'").first('n'), 0);
});
