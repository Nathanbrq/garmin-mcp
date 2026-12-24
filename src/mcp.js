// Serveur MCP sans état (Streamable HTTP, réponses JSON) branché sur l'API Intervals.icu.
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const range = {
  oldest: { type: 'string', description: 'Date de début AAAA-MM-JJ' },
  newest: { type: 'string', description: 'Date de fin AAAA-MM-JJ' },
};
const workout = {
  date: { type: 'string', description: 'Date prévue AAAA-MM-JJ' },
  name: { type: 'string', description: 'Nom de la séance' },
  sport: { type: 'string', enum: ['Run', 'Ride', 'Swim', 'WeightTraining'], description: 'Sport (WeightTraining = musculation)' },
  steps: {
    type: 'string',
    description:
      'Séance au format texte Intervals.icu, une étape par ligne. "m" = minutes, "s" = secondes, ' +
      '"km" ou "mtr" = distance. Vélo (home trainer, MyWhoosh) : cibles de puissance en % de FTP ou en watts, ' +
      'ex. "- 8m 95% 90rpm" ou "- 5m 220w". Exemple course :\nWarmup\n- 15m Z2 HR\n\n6x\n- 1km 4:15/km Pace\n- 2m Z1 HR\n\nCooldown\n- 10m Z1 HR',
  },
};
// Intervals.icu refuse le type "Triathlon" : une course multisport est enregistrée en "Other".
const raceSport = { type: 'string', enum: ['Run', 'Ride', 'Swim', 'Triathlon'], description: 'Sport' };

const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const read = { readOnlyHint: true };

function checkDate(v) {
  if (!DATE.test(v ?? '')) throw new Error(`Date invalide : ${v} (format AAAA-MM-JJ)`);
  return v;
}
function period(a) {
  return `oldest=${checkDate(a.oldest)}&newest=${checkDate(a.newest)}`;
}
function eventId(v) {
  if (!Number.isInteger(v) || v <= 0) throw new Error('id de séance invalide');
  return v;
}

async function api(env, path, method = 'GET', body) {
  const base = env.INTERVALS_BASE || 'https://intervals.icu';
  const res = await fetch(`${base}/api/v1/athlete/${encodeURIComponent(env.INTERVALS_ATHLETE_ID)}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`API_KEY:${env.INTERVALS_API_KEY}`)}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const out = await res.text();
  if (!res.ok) throw new Error(`Intervals.icu ${res.status} : ${out.slice(0, 300)}`);
  return out ? JSON.parse(out) : { ok: true };
}

// Enlève les champs vides pour raccourcir les réponses.
const compact = (v) =>
  JSON.stringify(v, (k, x) => (k && (x === null || (Array.isArray(x) && x.length === 0)) ? undefined : x)) ?? 'null';

const event = (a, category = 'WORKOUT') => ({
  category,
  start_date_local: `${checkDate(a.date)}T00:00:00`,
  type: a.sport === 'Triathlon' ? 'Other' : a.sport,
  name: a.name,
  description: a.steps,
});

async function onlyWorkout(env, id) {
  const found = await api(env, `/events/${eventId(id)}`);
  if (!['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C'].includes(found.category)) {
    throw new Error("Cet événement n'est ni une séance ni une course : je n'y touche pas.");
  }
  return found;
}

const tools = [
  {
    name: 'get_profile',
    description: "Profil de l'athlète : seuils, zones d'allure et de fréquence cardiaque.",
    inputSchema: schema({}, []),
    annotations: read,
    run: (env) => api(env, ''),
  },
  {
    name: 'get_activities',
    description: 'Activités réalisées sur une période.',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: (env, a) => api(env, `/activities?${period(a)}`),
  },
  {
    name: 'get_wellness',
    description: 'Données quotidiennes : sommeil, VFC, FC repos, forme (ctl) et fatigue (atl).',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: (env, a) => api(env, `/wellness?${period(a)}`),
  },
  {
    name: 'get_best_efforts',
    description: "Meilleures allures en course par distance, pour estimer des chronos de course.",
    inputSchema: schema({ days: { type: 'integer', minimum: 7, maximum: 730 } }, []),
    annotations: read,
    run: (env, a) => api(env, `/pace-curves?type=Run&curves=${Number.isInteger(a.days) ? a.days : 90}d`),
  },
  {
    name: 'get_power_curve',
    description: 'Meilleures puissances à vélo par durée, home trainer compris.',
    inputSchema: schema({ days: { type: 'integer', minimum: 7, maximum: 730 } }, []),
    annotations: read,
    run: (env, a) => api(env, `/power-curves?type=Ride&curves=${Number.isInteger(a.days) ? a.days : 90}d`),
  },
  {
    name: 'get_planned',
    description: 'Séances et courses prévues au calendrier.',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: (env, a) => api(env, `/events?${period(a)}`),
  },
  {
    name: 'create_workout',
    description: 'Crée une séance au calendrier ; Intervals.icu la transmet à Garmin.',
    inputSchema: schema(workout, ['date', 'name', 'sport', 'steps']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: (env, a) => {
      if (a.sport === 'Triathlon') throw new Error('Triathlon : utiliser create_race');
      return api(env, '/events', 'POST', event(a));
    },
  },
  {
    name: 'create_race',
    description:
      'Ajoute une course au calendrier avec sa priorité : A (objectif principal), B (importante) ou C (préparation). ' +
      'steps décrit la distance et la cible, ex. "- 21.1km 3:47/km Pace".',
    inputSchema: schema({ ...workout, sport: raceSport, priority: { type: 'string', enum: ['A', 'B', 'C'] } }, ['date', 'name', 'sport', 'steps', 'priority']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: (env, a) => {
      if (!['A', 'B', 'C'].includes(a.priority)) throw new Error('Priorité attendue : A, B ou C');
      return api(env, '/events', 'POST', event(a, `RACE_${a.priority}`));
    },
  },
  {
    name: 'update_workout',
    description: 'Remplace une séance ou une course prévue (la catégorie est conservée).',
    inputSchema: schema({ id: { type: 'integer' }, ...workout, sport: { type: 'string', enum: [...workout.sport.enum, 'Triathlon'], description: 'Sport' } }, ['id', 'date', 'name', 'sport', 'steps']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      const { category } = await onlyWorkout(env, a.id);
      if (a.sport === 'Triathlon' && category === 'WORKOUT') throw new Error('Triathlon : réservé aux courses');
      return api(env, `/events/${a.id}`, 'PUT', event(a, category));
    },
  },
  {
    name: 'delete_workout',
    description: 'Supprime une séance ou une course prévue.',
    inputSchema: schema({ id: { type: 'integer' } }, ['id']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      await onlyWorkout(env, a.id);
      return api(env, `/events/${a.id}`, 'DELETE');
    },
  },
];

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

export async function handleMcp(request, env) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  let msg;
  try {
    msg = await request.json();
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  }
  const { id, method, params = {} } = msg ?? {};
  if (id === undefined) return new Response(null, { status: 202 }); // notification
  const reply = (result) => Response.json({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => Response.json({ jsonrpc: '2.0', id, error: { code, message } });

  if (method === 'initialize') {
    return reply({
      protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'garmin-intervals', version: '1.0.0' },
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: tools.map(({ run, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return fail(-32602, 'Outil inconnu');
    try {
      return reply({ content: [{ type: 'text', text: compact(await tool.run(env, params.arguments ?? {})) }] });
    } catch (e) {
      return reply({ content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return fail(-32601, 'Méthode inconnue');
}
