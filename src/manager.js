import { ToolError } from './tools.js';
import { redactSecrets } from './writes.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ID = /^mj_[a-f0-9]{24}$/;
export const managerRequired = (env) => env.MANAGER_REQUIRED === 'true';
const cleaned = (s) => redactSecrets(s.replace(/<private\b[^>]*>[\s\S]*?<\/private>/gi, '[PRIVATE]'));
export const bodyHash = async (body) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)))].map((v) => v.toString(16).padStart(2, '0')).join('');

export async function managerStatus(env) {
  const value = await env.DB.prepare("SELECT value FROM meta WHERE key = 'manager'").first('value');
  const state = value ? JSON.parse(value) : {};
  return { required: managerRequired(env), online: state.ready === true && Date.now() - (state.seen || 0) < 30_000,
    host: state.host || null, model: state.model || null, last_seen: state.seen ? new Date(state.seen).toISOString() : null };
}

export async function requireManager(env) {
  if (managerRequired(env) && !(await managerStatus(env)).online) {
    throw new ToolError('Talisman is unavailable: its context-manager computer is offline or its local model is not ready. Reads and new writes are denied; nothing was queued. Try again when it is awake and connected.');
  }
}

export async function enqueueModel(env, kind, request, timeout = 180_000) {
  if (!(await managerStatus(env)).online) throw new ToolError('The local context manager is offline or not ready.');
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM manager_jobs WHERE status IN ('queued','running') AND deadline > ?1").bind(Date.now()).first('n');
  if (pending >= 20) throw new ToolError('The local model is busy. Try again shortly.');
  const id = 'mj_' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  await env.DB.prepare('INSERT INTO manager_jobs (id,kind,request,deadline,created_at) VALUES (?1,?2,?3,?4,?5)')
    .bind(id, kind, JSON.stringify(request), Date.now() + timeout, new Date().toISOString()).run();
  return id;
}

export async function waitModel(env, id, waitMs) {
  const until = Date.now() + waitMs;
  for (;;) {
    const row = await env.DB.prepare('SELECT * FROM manager_jobs WHERE id = ?1').bind(id).first();
    if (!row) throw new ToolError('Unknown context request. Start a new request.');
    if (row.status === 'failed') throw new ToolError('The local model could not complete this request. Try a shorter request.');
    if (row.deadline < Date.now()) throw new ToolError('The local model request expired. Start a new request.');
    if (row.status === 'done') return JSON.parse(row.result);
    if (Date.now() >= until) return null;
    await sleep(500);
  }
}

export async function localSummary(env, instructions, input, schema) {
  const id = await enqueueModel(env, 'summary', { instructions, input, schema, max_tokens: 2200 });
  const result = await waitModel(env, id, Number(env.MANAGER_SUMMARY_WAIT_MS ?? 175_000));
  if (!result) throw new ToolError('The local summary timed out.');
  return result;
}

export const CONTEXT_TOOL = {
  name: 'get_context',
  description: 'Get source-cited context selected by the owner’s local small model. Use before answering project questions. Keep the returned tag and cursor in this conversation and send them next time. For pending work, call again with only request_id. Ambiguous results require clarification; not_found does not prove the information is absent.',
  inputSchema: { type: 'object', additionalProperties: false, properties: {
    query: { type: 'string', description: 'The question or task, up to 2000 characters' },
    tag: { type: 'string', description: 'Project note title or path, if known' },
    cursor: { type: 'string', description: 'Node path returned on the previous request in this conversation' },
    request_id: { type: 'string', description: 'Resume pending work without creating another request' },
  } },
};

export async function getContext(env, args) {
  let id = args.request_id;
  if (id !== undefined && (typeof id !== 'string' || !ID.test(id))) throw new ToolError('Invalid request_id.');
  if (id) {
    const row = await env.DB.prepare('SELECT kind FROM manager_jobs WHERE id = ?1').bind(id).first();
    if (row?.kind !== 'context') throw new ToolError('Unknown context request.');
  } else {
    if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 2000) throw new ToolError('query must contain 1–2000 characters.');
    if (['tag','cursor'].some((k) => args[k] !== undefined && (typeof args[k] !== 'string' || args[k].length > 500))) throw new ToolError('tag and cursor must be strings of at most 500 characters.');
    id = await enqueueModel(env, 'context', { query: cleaned(args.query.trim()), tag: args.tag || '', cursor: args.cursor || '' });
  }
  const result = await waitModel(env, id, Number(env.MANAGER_WAIT_MS ?? 18_000));
  if (!result) return { status: 'pending', request_id: id, message: 'The local model is working. Call get_context again with only this request_id.' };
  for (const source of result.sources) {
    const body = await env.DB.prepare('SELECT body FROM notes WHERE path = ?1').bind(source.path).first('body');
    if (body === null || source.hash !== await bodyHash(body)) return { status: 'stale', request_id: id, sources: [], message: 'A source changed after this request. Start a new get_context query.' };
  }
  return { request_id: id, ...result };
}

function matches(value, schema) {
  if (schema.type === 'string') return typeof value === 'string' && (!schema.enum || schema.enum.includes(value));
  if (schema.type === 'array') return Array.isArray(value) && value.length <= 30 && value.every((v) => matches(v, schema.items));
  if (schema.type === 'object') return value && typeof value === 'object' && !Array.isArray(value)
    && schema.required.every((k) => k in value) && Object.entries(schema.properties).every(([k, s]) => matches(value[k], s));
  return false;
}

// Only the manager credential can access this API, including its privileged mirror reads.
export async function managerApi(req, env, url) {
  const db = env.DB, now = Date.now();
  if (url.pathname === '/api/manager/notes' && req.method === 'GET') {
    const after = url.searchParams.get('after') || '';
    const { results } = await db.prepare('SELECT path,title,body,updated_at FROM notes WHERE path > ?1 ORDER BY path LIMIT 100').bind(after).all();
    const notes = await Promise.all(results.map(async (n) => ({ ...n, hash: await bodyHash(n.body), body: cleaned(n.body) })));
    const version = await db.prepare("SELECT value FROM meta WHERE key = 'last_sync'").first('value');
    return json({ notes, version, next: results.length === 100 ? results.at(-1).path : null });
  }
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ error: 'send a JSON object' }, 400);
  if (url.pathname === '/api/manager/heartbeat') {
    if (typeof b.instance !== 'string' || !/^[a-f0-9-]{36}$/.test(b.instance)) return json({ error: 'invalid instance' }, 400);
    const value = await db.prepare("SELECT value FROM meta WHERE key = 'manager'").first('value');
    const prev = value ? JSON.parse(value) : {};
    if (prev.instance && prev.instance !== b.instance && prev.ready && now - prev.seen < 30_000) return json({ error: 'another manager is active' }, 409);
    const state = { instance: b.instance, host: String(b.host || 'context manager').slice(0, 80),
      model: String(b.model || '').slice(0, 180), ready: b.ready === true, seen: now };
    await db.prepare("INSERT INTO meta (key,value) VALUES ('manager',?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(state)).run();
    return json(await managerStatus(env));
  }
  const state = JSON.parse((await db.prepare("SELECT value FROM meta WHERE key = 'manager'").first('value')) || '{}');
  if (!b.instance || b.instance !== state.instance || now - state.seen >= 30_000) return json({ error: 'active manager required' }, 409);
  if (url.pathname === '/api/manager/claim') {
    if (!state.ready) return json({ error: 'ready model required' }, 409);
    await db.prepare('DELETE FROM manager_jobs WHERE deadline < ?1').bind(now - 3600_000).run();
    const lease = crypto.randomUUID();
    const row = await db.prepare(`UPDATE manager_jobs SET status='running',lease=?1,lease_until=?2
      WHERE id=(SELECT id FROM manager_jobs WHERE deadline > ?3 AND (status='queued' OR (status='running' AND lease_until < ?3))
      ORDER BY CASE kind WHEN 'context' THEN 0 ELSE 1 END,created_at LIMIT 1) RETURNING *`).bind(lease, now + 120_000, now).first();
    return json({ job: row ? { id: row.id, kind: row.kind, lease, request: JSON.parse(row.request) } : null });
  }
  if (url.pathname === '/api/manager/done') {
    const row = typeof b.id === 'string' && await db.prepare('SELECT * FROM manager_jobs WHERE id = ?1').bind(b.id).first();
    if (!row || row.status !== 'running' || b.lease !== row.lease || row.lease_until < now || row.deadline < now) return json({ error: 'expired or unknown job lease' }, 409);
    if (b.error) {
      await db.prepare("UPDATE manager_jobs SET status='failed',error='local inference failed' WHERE id=?1 AND lease=?2").bind(row.id, row.lease).run();
      return json({ ok: true });
    }
    if (!b.result || typeof b.result !== 'object' || Array.isArray(b.result) || JSON.stringify(b.result).length > 21000) return json({ error: 'invalid result' }, 400);
    if (row.kind === 'summary' && !matches(b.result, JSON.parse(row.request).schema)) return json({ error: 'summary does not match its schema' }, 400);
    if (row.kind === 'context') {
      if (!['found','ambiguous','not_found','invalid_tag'].includes(b.result.status) || !Array.isArray(b.result.sources) || b.result.sources.length > 6) return json({ error: 'invalid context shape' }, 400);
      for (const source of b.result.sources) {
        const n = typeof source.path === 'string' && await db.prepare('SELECT body FROM notes WHERE path = ?1').bind(source.path).first();
        if (!n || source.hash !== await bodyHash(n.body) || typeof source.excerpt !== 'string' || !source.excerpt || source.excerpt.length > 2200 || !cleaned(n.body).includes(source.excerpt)) return json({ error: 'source changed or invalid excerpt' }, 409);
      }
      if (b.result.status === 'found' && !b.result.sources.length) return json({ error: 'found needs a source' }, 400);
      if (b.result.status === 'not_found' && b.result.sources.length) return json({ error: 'not_found cannot include sources' }, 400);
    }
    const usage = b.usage && typeof b.usage === 'object' ? JSON.stringify(b.usage).slice(0, 2000) : null;
    const output = cleaned(JSON.stringify(b.result));
    await db.prepare("UPDATE manager_jobs SET status='done',result=?3,usage=?4 WHERE id=?1 AND lease=?2")
      .bind(row.id, row.lease, output, usage).run();
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}
