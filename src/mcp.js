// Stateless MCP server (Streamable HTTP, JSON responses) on top of the Intervals.icu API.
import * as format from './format.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const range = {
  oldest: { type: 'string', description: 'Start date YYYY-MM-DD' },
  newest: { type: 'string', description: 'End date YYYY-MM-DD' },
};
const workout = {
  date: { type: 'string', description: 'Planned date YYYY-MM-DD' },
  name: { type: 'string', description: 'Workout or race name' },
  sport: { type: 'string', enum: ['Run', 'Ride', 'Swim', 'WeightTraining'], description: 'Sport (WeightTraining = strength session)' },
  steps: {
    type: 'string',
    description:
      'Workout in Intervals.icu text format, one step per line. "m" = minutes, "s" = seconds, ' +
      '"km" or "mtr" = distance. Cycling (indoor trainer, MyWhoosh): power targets in % FTP or watts, ' +
      'e.g. "- 8m 95% 90rpm" or "- 5m 220w". Running example:\nWarmup\n- 15m Z2 HR\n\n6x\n- 1km 4:15/km Pace\n- 2m Z1 HR\n\nCooldown\n- 10m Z1 HR',
  },
};
// Intervals.icu rejects the "Triathlon" type: multisport races are stored as "Other".
const raceSport = { type: 'string', enum: ['Run', 'Ride', 'Swim', 'Triathlon'], description: 'Sport' };

const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const read = { readOnlyHint: true };

function checkDate(v) {
  if (!DATE.test(v ?? '')) throw new Error(`Invalid date: ${v} (expected YYYY-MM-DD)`);
  return v;
}
function period(a) {
  return `oldest=${checkDate(a.oldest)}&newest=${checkDate(a.newest)}`;
}
function eventId(v) {
  if (!Number.isInteger(v) || v <= 0) throw new Error('Invalid event id');
  return v;
}

const api = (env, path, method, body) =>
  call(env, `/athlete/${encodeURIComponent(env.INTERVALS_ATHLETE_ID)}${path}`, method, body);

async function call(env, path, method = 'GET', body) {
  const base = env.INTERVALS_BASE || 'https://intervals.icu';
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`API_KEY:${env.INTERVALS_API_KEY}`)}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const out = await res.text();
  if (!res.ok) throw new Error(`Intervals.icu ${res.status}: ${out.slice(0, 300)}`);
  return out ? JSON.parse(out) : { ok: true };
}

// Drop empty fields to keep responses short.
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
    throw new Error("This event is neither a workout nor a race: leaving it untouched.");
  }
  return found;
}

const tools = [
  {
    name: 'get_profile',
    description: 'Athlete profile: age, weight, thresholds, pace and heart rate zones.',
    inputSchema: schema({}, []),
    annotations: read,
    run: async (env) => format.profile(await api(env, '')),
  },
  {
    name: 'get_activities',
    description: 'Completed activities over a period (summary). Use get_activity_detail for reps.',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: async (env, a) => format.activities(await api(env, `/activities?${period(a)}`)),
  },
  {
    name: 'get_activity_detail',
    description: 'One activity with its intervals (pace, heart rate, power per rep). id comes from get_activities.',
    inputSchema: schema({ id: { type: 'string' } }, ['id']),
    annotations: read,
    run: async (env, a) => {
      if (!/^i?\d+$/.test(a.id ?? '')) throw new Error('Invalid activity id');
      return format.activity(await call(env, `/activity/${a.id}?intervals=true`));
    },
  },
  {
    name: 'get_wellness',
    description: 'Daily data: sleep, HRV, resting HR, fitness (ctl) and fatigue (atl).',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: async (env, a) => format.wellness(await api(env, `/wellness?${period(a)}`)),
  },
  {
    name: 'get_best_efforts',
    description: 'Best running paces per distance, to estimate race times.',
    inputSchema: schema({ days: { type: 'integer', minimum: 7, maximum: 730 } }, []),
    annotations: read,
    run: async (env, a) => format.paces(await api(env, `/pace-curves?type=Run&curves=${Number.isInteger(a.days) ? a.days : 90}d`)),
  },
  {
    name: 'get_power_curve',
    description: 'Best cycling power per duration, indoor rides included.',
    inputSchema: schema({ days: { type: 'integer', minimum: 7, maximum: 730 } }, []),
    annotations: read,
    run: async (env, a) => format.powers(await api(env, `/power-curves?type=Ride&curves=${Number.isInteger(a.days) ? a.days : 90}d`)),
  },
  {
    name: 'get_planned',
    description: 'Planned workouts and races in the calendar.',
    inputSchema: schema(range, ['oldest', 'newest']),
    annotations: read,
    run: async (env, a) => format.events(await api(env, `/events?${period(a)}`)),
  },
  {
    name: 'create_workout',
    description: 'Create a planned workout; Intervals.icu forwards it to Garmin.',
    inputSchema: schema(workout, ['date', 'name', 'sport', 'steps']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: (env, a) => {
      if (a.sport === 'Triathlon') throw new Error('Triathlon: use create_race');
      return api(env, '/events', 'POST', event(a)).then(format.event);
    },
  },
  {
    name: 'create_race',
    description:
      'Add a race to the calendar with its priority: A (main goal), B (important) or C (tune-up). ' +
      'steps describes distance and target, e.g. "- 21.1km 3:47/km Pace".',
    inputSchema: schema({ ...workout, sport: raceSport, priority: { type: 'string', enum: ['A', 'B', 'C'] } }, ['date', 'name', 'sport', 'steps', 'priority']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: (env, a) => {
      if (!['A', 'B', 'C'].includes(a.priority)) throw new Error('Priority must be A, B or C');
      return api(env, '/events', 'POST', event(a, `RACE_${a.priority}`)).then(format.event);
    },
  },
  {
    name: 'update_workout',
    description: 'Replace a planned workout or race (category is kept).',
    inputSchema: schema({ id: { type: 'integer' }, ...workout, sport: { type: 'string', enum: [...workout.sport.enum, 'Triathlon'], description: 'Sport' } }, ['id', 'date', 'name', 'sport', 'steps']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      const { category } = await onlyWorkout(env, a.id);
      if (a.sport === 'Triathlon' && category === 'WORKOUT') throw new Error('Triathlon is only valid for races');
      return api(env, `/events/${a.id}`, 'PUT', event(a, category)).then(format.event);
    },
  },
  {
    name: 'delete_workout',
    description: 'Delete a planned workout or race.',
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
      serverInfo: { name: 'garmin-intervals', version: '1.1.0' },
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: tools.map(({ run, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return fail(-32602, 'Unknown tool');
    try {
      return reply({ content: [{ type: 'text', text: compact(await tool.run(env, params.arguments ?? {})) }] });
    } catch (e) {
      return reply({ content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return fail(-32601, 'Unknown method');
}
