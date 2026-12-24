// Keep only the fields useful for coaching: shorter answers, less personal data sent to Claude.
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
const list = (fn) => (v) => (Array.isArray(v) ? v.map(fn) : v);

const SPORT = ['types', 'ftp', 'indoor_ftp', 'w_prime', 'lthr', 'max_hr', 'threshold_pace', 'pace_units',
  'hr_zones', 'hr_zone_names', 'pace_zones', 'power_zones'];

export function profile(p, today = new Date()) {
  const born = p.icu_date_of_birth ? new Date(p.icu_date_of_birth) : null;
  let age;
  if (born) {
    age = today.getUTCFullYear() - born.getUTCFullYear();
    if (today.getUTCMonth() * 31 + today.getUTCDate() < born.getUTCMonth() * 31 + born.getUTCDate()) age--;
  }
  return {
    ...pick(p, ['sex', 'height', 'icu_weight', 'icu_resting_hr', 'timezone', 'measurement_preference']),
    age,
    threshold_pace_unit: 'm/s',
    sportSettings: p.sportSettings?.map((s) => pick(s, SPORT)),
  };
}

const ACTIVITY = ['id', 'start_date_local', 'type', 'name', 'description', 'race', 'distance', 'moving_time',
  'elapsed_time', 'total_elevation_gain', 'average_speed', 'gap', 'pool_length', 'average_heartrate',
  'max_heartrate', 'average_cadence', 'icu_average_watts', 'icu_weighted_avg_watts', 'icu_ftp', 'decoupling',
  'icu_training_load', 'icu_intensity', 'icu_atl', 'icu_ctl', 'icu_hr_zone_times', 'icu_zone_times',
  'pace_zone_times', 'calories', 'icu_rpe', 'feel', 'perceived_exertion', 'compliance', 'paired_event_id',
  'interval_summary', 'source', '_note'];

const INTERVAL = ['type', 'label', 'distance', 'moving_time', 'elapsed_time', 'average_speed', 'gap',
  'average_heartrate', 'max_heartrate', 'average_watts', 'weighted_average_watts', 'average_cadence',
  'intensity', 'zone', 'total_elevation_gain', 'decoupling'];

const EVENT = ['id', 'start_date_local', 'end_date_local', 'category', 'type', 'name', 'description', 'distance', 'moving_time',
  'icu_training_load', 'paired_activity_id'];

export const activities = list((a) => pick(a, ACTIVITY));
export const activity = (a) => ({ ...pick(a, ACTIVITY), intervals: (a.icu_intervals ?? []).map((i) => pick(i, INTERVAL)) });
export const event = (e) => pick(e, EVENT);
export const events = list(event);

export const wellness = list((d) => {
  const { updated, tempWeight, tempRestingHR, sportInfo, ...rest } = d;
  const eftp = sportInfo?.find((s) => s.type === 'Ride')?.eftp;
  return { ...rest, ride_eftp: eftp && Math.round(eftp) };
});

// Best efforts: a few reference points instead of the whole curve.
function curves(data, axis, targets, row, models) {
  if (!Array.isArray(data?.list)) return data;
  return data.list.map((c) => {
    const x = c[axis] ?? [];
    const wanted = new Set(targets.map((t) => x.findIndex((v) => Math.abs(v - t) < 1)));
    wanted.add(x.length - 1); // longest effort available
    return {
      period: c.label,
      efforts: [...wanted].filter((i) => i >= 0).sort((a, b) => a - b).map((i) => ({
        ...row(c, i),
        date: data.activities?.[c.activity_id?.[i]]?.start_date_local?.slice(0, 10),
      })),
      models: c[models],
    };
  });
}

export const paces = (d) => curves(d, 'distance', [400, 800, 1000, 1609.34, 3000, 5000, 10000, 15000, 16093.4],
  (c, i) => ({ meters: Math.round(c.distance[i]), seconds: c.values[i] }), 'paceModels');

export const powers = (d) => curves(d, 'secs', [5, 15, 30, 60, 120, 300, 480, 600, 1200, 1800, 3600, 7200],
  (c, i) => ({ seconds: c.secs[i], watts: c.values[i], watts_per_kg: c.watts_per_kg?.[i] }), 'powerModels');
