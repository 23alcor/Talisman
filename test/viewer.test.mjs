import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionCookie } from '../src/auth.js';
import { call, seeded } from './env.mjs';

test('viewer is private, read-only, and shows mirror and queue data', async () => {
  const env = await seeded();
  assert.equal((await call(env, '/viewer/api/graph')).status, 401);
  assert.equal((await call(env, '/viewer/graph-lib.js')).status, 401);
  const cookie = (await sessionCookie(env)).split(';')[0];
  const headers = { cookie };
  assert.equal((await call(env, '/viewer', { headers })).status, 200);
  const library = await call(env, '/viewer/graph-lib.js', { headers });
  assert.equal(library.status, 200);
  assert.match(library.headers.get('content-type'), /javascript/);
  assert.equal((await call(env, '/viewer/api/activity', { method: 'POST', headers })).status, 405);
  const graph = await (await call(env, '/viewer/api/graph', { headers })).json();
  assert.ok(graph.notes.find(n => n.title === 'Lantern').links.includes('Kiln'));
  assert.equal('body' in graph.notes[0], false);
  const note = await (await call(env, '/viewer/api/note?path=About%20Me.md', { headers })).json();
  assert.match(note.body, /Sam studies/);
  const activity = await (await call(env, '/viewer/api/activity', { headers })).json();
  assert.deepEqual(activity.captures, []);
  assert.deepEqual(activity.writes, []);
  env.MANAGER_REQUIRED = 'true';
  assert.equal((await call(env, '/viewer/api/graph', { headers })).status, 503);
  assert.equal((await call(env, '/viewer/api/activity', { headers })).status, 200);
});
