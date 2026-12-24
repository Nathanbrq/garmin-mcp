// End-to-end test: fake Intervals.icu + wrangler dev + full OAuth flow.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert';

const calls = [];
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url.includes('/events?') ? [] : req.url.endsWith('/events/7') ? { id: 7, category: 'NOTE' } : { id: 1, empty: null }));
  });
}).listen(8899);

const password = 'a-very-long-test-password';
const base = 'http://localhost:8787';
const dev = spawn('npx', ['wrangler', 'dev', '--port', '8787', '--var', `MCP_PASSWORD:${password}`,
  '--var', 'INTERVALS_API_KEY:k', '--var', 'INTERVALS_ATHLETE_ID:i1', '--var', 'INTERVALS_BASE:http://localhost:8899'],
  { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
dev.stdout.on('data', (d) => (log += d));
dev.stderr.on('data', (d) => (log += d));

try {
  for (let i = 0; i < 60; i++) {
    try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST' })).status, 401);

  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  const reg = await (await fetch(`${base}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }) })).json();
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, state: 's', scope: 'mcp',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: `${base}/mcp` });
  const page = await fetch(`${base}/authorize?${q}`);
  const html = await page.text();
  assert.equal(page.status, 200, html);
  const handle = html.match(/name="handle" value="([^"]+)"/)[1];
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const submit = (pw) => fetch(`${base}/authorize?${q}`, { method: 'POST', redirect: 'manual',
    headers: { cookie, origin: base }, body: new URLSearchParams({ handle, password: pw }) });
  assert.equal((await submit('faux')).status, 401);
  const ok = await submit(password);
  assert.equal(ok.status, 302, await ok.clone().text());
  const code = new URL(ok.headers.get('location')).searchParams.get('code');
  const tok = await (await fetch(`${base}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code',
    code, client_id: reg.client_id, redirect_uri: redirect, code_verifier: verifier, resource: `${base}/mcp` }) })).json();
  assert.ok(tok.access_token, JSON.stringify(tok));

  const rpc = async (method, params) => (await fetch(`${base}/mcp`, { method: 'POST',
    headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.equal((await rpc('tools/list')).result.tools.length, 10);
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
  assert.equal((await call('get_wellness', { oldest: '2026-12-01', newest: '2026-12-22' })).content[0].text, '{"id":1}');
  await call('create_workout', { date: '2026-12-23', name: 'Footing', sport: 'Run', steps: '- 30m Z2 HR' });
  assert.equal(calls.at(-1).method, 'POST');
  assert.equal(JSON.parse(calls.at(-1).body).start_date_local, '2026-12-23T00:00:00');
  assert.equal((await call('get_planned', { oldest: '2026-12-22', newest: '2026-12-31' })).content[0].text, '[]');
  await call('create_race', { date: '2027-04-25', name: 'Semi', sport: 'Run', steps: '- 21.1km 3:47/km Pace', priority: 'A' });
  assert.equal(JSON.parse(calls.at(-1).body).category, 'RACE_A');
  await call('create_race', { date: '2027-06-06', name: '70.3', sport: 'Triathlon', steps: 'Half', priority: 'A' });
  assert.equal(JSON.parse(calls.at(-1).body).type, 'Other');
  await call('create_workout', { date: '2026-12-28', name: 'Renfo', sport: 'WeightTraining', steps: 'Squats 4x8' });
  assert.equal(JSON.parse(calls.at(-1).body).type, 'WeightTraining');
  await call('get_power_curve', {});
  assert.ok(calls.at(-1).url.endsWith('/power-curves?type=Ride&curves=90d'));
  assert.equal((await call('delete_workout', { id: 7 })).isError, true);
  assert.ok(!calls.some((c) => c.method === 'DELETE'));
  assert.equal((await call('get_activities', { oldest: 'x', newest: 'y' })).isError, true);
  for (let i = 0; i < 4; i++) await submit('faux');
  assert.equal((await submit('faux')).status, 429);
  console.log('ALL TESTS PASSED');
} catch (e) {
  console.error(e.message, '\n', log.slice(-3000));
  process.exitCode = 1;
} finally {
  process.kill(-dev.pid);
  fake.close();
}
