// Stateless MCP server (Streamable HTTP, JSON responses) on top of the Intervals.icu API.
import * as format from './format.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const DAYS_OFF = ['HOLIDAY', 'SICK', 'INJURED'];
const FEELINGS = ['soreness', 'fatigue', 'stress', 'mood', 'motivation', 'injury'];
const LIMITS = { ftp: [50, 600], lthr: [80, 220], max_hr: [100, 240] };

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

const score = (max) => ({ type: 'integer', minimum: 1, maximum: max });
const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const read = { readOnlyHint: true };

function checkDate(v) {
  if (!DATE.test(v ?? '')) throw new Error(`Invalid date: ${v} (expected YYYY-MM-DD)`);
  return v;
}
function period(a) {
  return `oldest=${checkDate(a.oldest)}&newest=${checkDate(a.newest)}`;
}
const addDays = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
const append = (old, note) => (old ? `${old}\n${note}` : note);
function checkScore(name, v, max) {
  if (!Number.isInteger(v) || v < 1 || v > max) throw new Error(`${name} must be between 1 and ${max}`);
  return v;
}
function activityId(v) {
  if (!/^i?\d+$/.test(v ?? '')) throw new Error('Invalid activity id');
  return v;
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

async function onlyWorkout(env, id, extra = []) {
  const found = await api(env, `/events/${eventId(id)}`);
  if (!['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C', ...extra].includes(found.category)) {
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
      return format.activity(await call(env, `/activity/${activityId(a.id)}?intervals=true`));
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
    description: 'Delete a planned workout, race or unavailability.',
    inputSchema: schema({ id: { type: 'integer' } }, ['id']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      await onlyWorkout(env, a.id, DAYS_OFF);
      return api(env, `/events/${a.id}`, 'DELETE');
    },
  },
  {
    name: 'move_workout',
    description:
      'Move a planned workout or race to another date, keeping its content. For "reorganize my week": read the plan first ' +
      'and keep the weekly load about the same. If a simple move is enough, do it and say so. If other workouts must be ' +
      'moved or changed, show the new plan and wait for approval before writing anything.',
    inputSchema: schema({ id: { type: 'integer' }, date: { type: 'string', description: 'New date YYYY-MM-DD' } }, ['id', 'date']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      const date = checkDate(a.date);
      const found = await onlyWorkout(env, a.id);
      const body = { start_date_local: `${date}T${found.start_date_local?.slice(11) || '00:00:00'}` };
      if (found.end_date_local && found.start_date_local) {
        const days = Math.round((Date.parse(found.end_date_local.slice(0, 10)) - Date.parse(found.start_date_local.slice(0, 10))) / DAY);
        body.end_date_local = `${addDays(date, days)}T00:00:00`;
      }
      return api(env, `/events/${a.id}`, 'PUT', body).then(format.event);
    },
  },
  {
    name: 'log_activity_feedback',
    description: 'Record how a completed activity felt. rpe: 1 (very easy) to 10 (maximal). feel: 1 (strong) to 5 (weak). note is added to the description.',
    inputSchema: schema({ id: { type: 'string' }, rpe: score(10), feel: score(5), note: { type: 'string' } }, ['id']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (env, a) => {
      const id = activityId(a.id);
      const body = {};
      if (a.rpe !== undefined) body.icu_rpe = checkScore('rpe', a.rpe, 10);
      if (a.feel !== undefined) body.feel = checkScore('feel', a.feel, 5);
      if (a.note) body.description = append((await call(env, `/activity/${id}`)).description, a.note);
      if (!Object.keys(body).length) throw new Error('Nothing to record');
      return format.activities([await call(env, `/activity/${id}`, 'PUT', body)])[0];
    },
  },
  {
    name: 'log_wellness',
    description:
      'Record how the athlete feels on a day. Scores go from 1 (best) to 4 (worst): soreness, fatigue, stress, mood, ' +
      'motivation, injury (1 = none). Put where it hurts in comment. Only the given fields change.',
    inputSchema: schema({ date: { type: 'string', description: 'YYYY-MM-DD' }, ...Object.fromEntries(FEELINGS.map((k) => [k, score(4)])), comment: { type: 'string' } }, ['date']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (env, a) => {
      const date = checkDate(a.date);
      const body = {};
      for (const k of FEELINGS) if (a[k] !== undefined) body[k] = checkScore(k, a[k], 4);
      if (a.comment) body.comments = append((await api(env, `/wellness/${date}`)).comments, a.comment);
      if (!Object.keys(body).length) throw new Error('Nothing to record');
      return format.wellness([await api(env, `/wellness/${date}`, 'PUT', body)])[0];
    },
  },
  {
    name: 'add_unavailability',
    description: 'Mark days off in the calendar: HOLIDAY (vacation, travel, busy), SICK or INJURED. end is the last day included. Then offer to adapt the planned workouts.',
    inputSchema: schema(
      { start: { type: 'string', description: 'First day YYYY-MM-DD' }, end: { type: 'string', description: 'Last day YYYY-MM-DD' },
        type: { type: 'string', enum: DAYS_OFF }, name: { type: 'string' }, note: { type: 'string' } },
      ['start', 'end', 'type', 'name']),
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: (env, a) => {
      if (!DAYS_OFF.includes(a.type)) throw new Error('type must be HOLIDAY, SICK or INJURED');
      const start = checkDate(a.start);
      if (checkDate(a.end) < start) throw new Error('end is before start');
      return api(env, '/events', 'POST', { category: a.type, start_date_local: `${start}T00:00:00`,
        end_date_local: `${addDays(a.end, 1)}T00:00:00`, name: a.name, description: a.note }).then(format.event);
    },
  },
  {
    name: 'update_threshold',
    description:
      'Change FTP, threshold heart rate, max heart rate or threshold pace of a sport. All training zones depend on them: ' +
      'call it only when the athlete asks for that value or approves your proposal (show old and new first). ' +
      'There is no VMA field: from a VMA, propose a threshold pace, say how you derived it and wait for approval.',
    inputSchema: schema({ sport: { type: 'string', enum: ['Run', 'Ride', 'Swim'] }, ftp: { type: 'integer' }, lthr: { type: 'integer' },
      max_hr: { type: 'integer' }, threshold_pace: { type: 'string', description: 'm:ss per km (Run) or per 100 m (Swim)' } }, ['sport']),
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (env, a) => {
      if (!['Run', 'Ride', 'Swim'].includes(a.sport)) throw new Error('sport must be Run, Ride or Swim');
      const body = {};
      for (const [k, [min, max]] of Object.entries(LIMITS)) {
        if (a[k] === undefined) continue;
        if (!Number.isInteger(a[k]) || a[k] < min || a[k] > max) throw new Error(`${k} must be between ${min} and ${max}`);
        body[k] = a[k];
      }
      if (a.threshold_pace !== undefined) {
        const m = /^(\d{1,2}):([0-5]\d)$/.exec(a.threshold_pace);
        const seconds = m && Number(m[1]) * 60 + Number(m[2]);
        const [meters, min, max] = a.sport === 'Run' ? [1000, 150, 600] : [100, 55, 240];
        if (a.sport === 'Ride' || !seconds || seconds < min || seconds > max) throw new Error('Invalid threshold_pace');
        body.threshold_pace = meters / seconds;
      }
      if (!Object.keys(body).length) throw new Error('Nothing to change');
      const before = await api(env, `/sport-settings/${a.sport}`);
      const recalc = body.lthr !== undefined || body.max_hr !== undefined;
      const after = await api(env, `/sport-settings/${a.sport}?recalcHrZones=${recalc}`, 'PUT', body);
      const keys = Object.keys(body);
      const only = (o) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
      return { sport: a.sport, before: only(before), after: only(after), threshold_pace_unit: 'm/s' };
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
      serverInfo: { name: 'garmin-intervals', version: '1.2.0' },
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
