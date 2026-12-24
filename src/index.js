import { OAuthProvider, AuthorizationError } from '@cloudflare/workers-oauth-provider';
import { handleMcp } from './mcp.js';

// Seul Claude peut recevoir un jeton.
const ALLOWED_REDIRECT_HOSTS = ['claude.ai', 'claude.com'];
const MAX_FAILURES = 5;
const WINDOW_SECONDS = 900;

const escape = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (body, status) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

async function sha256(v) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
}
async function samePassword(a, b) {
  return crypto.subtle.timingSafeEqual(await sha256(a), await sha256(b));
}

async function authorize(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  if (!env.MCP_PASSWORD || env.MCP_PASSWORD.length < 20) {
    return text('MCP_PASSWORD manquant ou trop court (20 caractères minimum).', 500);
  }
  if (request.method === 'GET') {
    const auth = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(auth);
    if (!ALLOWED_REDIRECT_HOSTS.includes(details.redirectHost)) return text('Application non autorisée.', 403);
    const consent = await oauth.beginConsent(auth);
    consent.headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(`<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connexion Garmin MCP</title>
<h1>Autoriser ${escape(details.clientName)} ?</h1>
<p>L'accès sera envoyé à <strong>${escape(details.redirectHost)}</strong>.</p>
<form method="post">
<input type="hidden" name="handle" value="${escape(consent.handle)}">
<p><label>Mot de passe <input type="password" name="password" required></label></p>
<button>Autoriser</button></form>`, { headers: consent.headers });
  }
  if (request.method !== 'POST') return text('Méthode non autorisée.', 405);

  const key = `fail:${request.headers.get('CF-Connecting-IP') ?? 'local'}`;
  const failures = Number(await env.OAUTH_KV.get(key)) || 0;
  if (failures >= MAX_FAILURES) return text('Trop de tentatives. Réessayez dans 15 minutes.', 429);

  const form = await request.formData();
  if (!(await samePassword(String(form.get('password') ?? ''), env.MCP_PASSWORD))) {
    await env.OAUTH_KV.put(key, String(failures + 1), { expirationTtl: WINDOW_SECONDS });
    return text('Mot de passe incorrect. Revenez en arrière et réessayez.', 401);
  }
  const approved = await oauth.approveConsent(request, String(form.get('handle')), { scope: ['mcp'] });
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: 'owner',
    metadata: {},
    scope: ['mcp'],
    props: { userId: 'owner' },
  });
  approved.headers.set('Location', redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

const pages = {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/authorize') return text('Not found', 404);
    try {
      return await authorize(request, env);
    } catch (e) {
      if (e instanceof AuthorizationError) return text(`Demande invalide : ${e.description}`, 400);
      throw e;
    }
  },
};

export default {
  fetch(request, env, ctx) {
    const { origin } = new URL(request.url);
    return new OAuthProvider({
      apiRoute: '/mcp',
      apiHandler: { fetch: handleMcp },
      defaultHandler: pages,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: ['mcp'],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    }).fetch(request, env, ctx);
  },
};
