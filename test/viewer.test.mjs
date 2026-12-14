import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import graphBundle from '../src/graph-bundle.js';
import { sessionCookie } from '../src/auth.js';
import { call, seeded } from './env.mjs';

test('bundled viewer uses graph helpers that run in the browser', async () => {
  const bundle = await build({ entryPoints:['src/viewer.js'], bundle:true, platform:'node', format:'esm', keepNames:true, write:false });
  const { viewerPage } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const script = viewerPage.match(/<script>\n([\s\S]*)<\/script>/)[1];
  assert.doesNotMatch(script, /\b__name\b/);
  const browser = { window:{}, performance:{now:()=>0}, console:{warn(){}}, setTimeout, clearTimeout, setInterval:()=>0, clearInterval:()=>{} };
  runInNewContext(graphBundle, browser, {timeout:5000});
  const systems = browser.window.talismanSystems;
  assert.deepEqual([...systems.collectFolders([{folder:'Projects/Example'}]).keys()], ['Projects','Projects/Example']);
  const planets = [{id:'example',degree:5}];
  systems.assignPlanetOrbits(planets, 50);
  assert.ok(planets[0].orbitRadius > 50);
  assert.equal(systems.classifySystems(planets, []).size, 0);
  assert.equal(systems.groupFloatingNodes(planets, []).get('example').id, 'example');
});

test('viewer is private, read-only, and shows mirror and queue data', async () => {
  const env = await seeded();
  const icon = await call(env, '/favicon.png');
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.deepEqual([...new Uint8Array(await icon.arrayBuffer()).slice(0,8)], [137,80,78,71,13,10,26,10]);
  assert.equal((await call(env, '/viewer/api/graph')).status, 401);
  assert.equal((await call(env, '/viewer/graph-lib.js')).status, 401);
  const cookie = (await sessionCookie(env)).split(';')[0];
  const headers = { cookie };
  const viewer = await call(env, '/viewer', { headers });
  assert.equal(viewer.status, 200);
  assert.match(await viewer.text(), /rel="icon"[^>]+href="\/favicon\.png\?v=orbit-star"/);
  assert.match(viewer.headers.get('content-security-policy'), /img-src 'self'/);
  const library = await call(env, '/viewer/graph-lib.js', { headers });
  assert.equal(library.status, 200);
  assert.match(library.headers.get('content-type'), /javascript/);
  assert.equal((await call(env, '/viewer/api/activity', { method: 'POST', headers })).status, 405);
  await env.DB.prepare("UPDATE notes SET created_at = '2026-12-07T09:00' WHERE path = 'About Me.md'").run();
  await env.DB.prepare("UPDATE notes SET body = ?1 WHERE path = 'About Me.md'").bind('---\ntype: session\nproject: "[[Lantern]]"\n---\nSam studies.').run();
  const graph = await (await call(env, '/viewer/api/graph', { headers })).json();
  assert.equal(graph.notes.find(n => n.path === 'About Me.md').created_at, '2026-12-07T09:00');
  assert.ok(graph.notes.find(n => n.path === 'About Me.md').updated_at);
  assert.equal(graph.notes.find(n => n.path === 'About Me.md').project, 'Lantern');
  assert.ok(graph.notes.find(n => n.title === 'Lantern').links.includes('Kiln'));
  assert.equal('body' in graph.notes[0], false);
  const note = await (await call(env, '/viewer/api/note?path=About%20Me.md', { headers })).json();
  assert.match(note.body, /Sam studies/);
  const activity = await (await call(env, '/viewer/api/activity', { headers })).json();
  assert.deepEqual(activity.captures, []);
  assert.equal(activity.writer.online, false);
  assert.equal(activity.processing.configured, false);
  env.MANAGER_REQUIRED = 'true';
  assert.equal((await call(env, '/viewer/api/graph', { headers })).status, 503);
  assert.equal((await call(env, '/viewer/api/activity', { headers })).status, 200);
});


test('activity links each received capture to its latest vault write without exposing transcript text', async () => {
  const env = await seeded();
  const send = await call(env, '/api/capture', {method:'POST',headers:{authorization:'Bearer test-mcp-token-0123456789','content-type':'application/json'},body:JSON.stringify({capture_id:'capture123',source:'codex',transcript:'private transcript text',final:true})});
  assert.equal(send.status,200);
  const headers={cookie:(await sessionCookie(env)).split(';')[0]};
  const waiting=await (await call(env,'/viewer/api/activity',{headers})).json();
  assert.equal(waiting.captures[0].status,'waiting');
  assert.ok(waiting.captures[0].quiet_until);
  assert.equal(waiting.captures[0].write_status,null);
  assert.equal(waiting.captures[0].project,null);
  await env.DB.prepare("INSERT INTO writes (id,kind,key,revision,payload,status,created_at,path) VALUES ('write123','session','session:cap_capture123',1,'{}','saved','2026-12-08T12:00:00Z','Sessions/example.md')").run();
  await env.DB.prepare("UPDATE writes SET payload = ?1 WHERE id='write123'").bind(JSON.stringify({project:'Lantern',summary:'Shipped the beta.'})).run();
  await env.DB.prepare("UPDATE captures SET status='done',summarized_rev=revision WHERE id='capture123'").run();
  const response=await (await call(env,'/viewer/api/activity',{headers})).json();
  assert.equal(response.captures[0].write_status,'saved');
  assert.equal(response.captures[0].project,'Lantern');
  assert.equal(response.captures[0].summary,'Shipped the beta.');
  assert.equal(response.captures[0].write_path,'Sessions/example.md');
  assert.equal(response.captures[0].revision,response.captures[0].summarized_rev);
  assert.equal('transcript' in response.captures[0],false);
  await env.DB.prepare("UPDATE captures SET status='error',error='summary failed',attempts=3 WHERE id='capture123'").run();
  const failed=await (await call(env,'/viewer/api/activity',{headers})).json();
  assert.equal(failed.captures[0].status,'error');
  assert.equal(failed.captures[0].attempts,3);
});

test('older items needing confirmation or missing a project appear first', async () => {
  const env=await seeded();
  for(const [id,status,time,project] of [['newer','done','2026-12-10T12:00:00Z','Lantern'],['older','needs_review','2026-12-01T12:00:00Z','Lantern'],['new-review','needs_review','2026-12-05T12:00:00Z',null],['old-unassigned','done','2026-11-01T12:00:00Z',null]]){
    await env.DB.prepare('INSERT INTO captures (id,source,transcript,status,received_at,updated_at,hint_target) VALUES (?1,?2,?3,?4,?5,?5,?6)').bind(id,'conversate','test',status,time,project).run();
  }
  const headers={cookie:(await sessionCookie(env)).split(';')[0]};
  const activity=await (await call(env,'/viewer/api/activity',{headers})).json();
  assert.deepEqual(activity.captures.map(c=>c.id),['new-review','older','old-unassigned','newer']);
});
