// Gives every Steam Deck preset a frame limit, a TDP and a GPU clock. Some presets were saved
// without one ("no limit", "automatic"), which left a gap in the website and made the Decky plugin
// keep whatever the last preset set. Values already in a preset are never changed. Safe to re-run.
//
//   node scripts/fill-presets.mjs          fill public/data/profiles/*.json
//   node scripts/fill-presets.mjs --check  only report what would change
//
// Rules, per game and Deck model:
//   - TDP: Max Performance without one gets the Deck's full 15 W. Max Battery and Optimal sit
//     between their neighbours.
//   - GPU clock: what other presets on this model pair with that TDP (the median, from the data
//     itself), kept between the neighbouring presets' clocks.
//   - Frame limit: a step the screen paces evenly. Max Performance locks to the highest step at or
//     under the top of its expected frame rate; the others to the step nearest the bottom of it.
//   - Then Max Battery <= Optimal <= Max Performance for each of the three, and the refresh rate is
//     moved to one the frame limit divides, if it isn't already.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = new URL('../public/data/profiles/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CHECK = process.argv.includes('--check');
const KINDS = ['MaxBattery', 'Optimal', 'MaxPerformance'];
const TDP = [3, 15];
const STEPS = { lcd: [30, 40, 60], oled: [30, 40, 45, 60, 90] };
const REFRESH = { lcd: [40, 60], oled: [45, 90] };

const has = (v) => typeof v === 'number' && v > 0;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
const games = files.map((f) => ({ f, data: JSON.parse(readFileSync(join(DIR, f), 'utf8')) }));

// Median GPU clock per (model, TDP) across presets that have both.
const pairs = {};
for (const { data } of games) {
  for (const [model, dev] of Object.entries(data.devices ?? {})) {
    for (const k of KINDS) {
      const p = dev.profiles?.[k];
      if (p && has(p.TdpLimitWatts) && has(p.GpuClockMhz)) ((pairs[model] ??= {})[Math.round(p.TdpLimitWatts)] ??= []).push(p.GpuClockMhz);
    }
  }
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
function gpuFor(model, tdp) {
  const table = pairs[model] ?? pairs.lcd;
  const known = Object.keys(table).map(Number).sort((a, b) => a - b);
  const nearest = known.reduce((best, t) => (Math.abs(t - tdp) < Math.abs(best - tdp) ? t : best), known[0]);
  return Math.round(median(table[nearest]) / 100) * 100;
}

function fpsNumbers(text) {
  return (String(text ?? '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => n >= 10 && n <= 240).slice(0, 2);
}
function nearestStep(fps, steps) {
  return steps.reduce((best, s) => (Math.abs(Math.log(fps / s)) < Math.abs(Math.log(fps / best)) - 1e-9 ? s : best), steps[0]);
}
function fpsFor(kind, p, steps) {
  const n = fpsNumbers(p.ExpectedFps);
  if (!n.length) return has(p.RefreshRateHz) ? steps.filter((s) => s <= p.RefreshRateHz).pop() ?? steps[0] : steps[0];
  if (kind === 'MaxPerformance') return steps.filter((s) => s <= Math.max(...n) * 1.02).pop() ?? steps[0];
  return nearestStep(Math.min(...n), steps);
}
function refreshFor(fps, model, current) {
  if (has(current) && current % fps === 0) return current;
  const [lo, hi] = REFRESH[model];
  for (let m = 1; fps * m <= hi; m++) if (fps * m >= lo) return fps * m;
  return current;
}

let changedFiles = 0;
const counts = {};
for (const { f, data } of games) {
  let changed = false;
  for (const [model, dev] of Object.entries(data.devices ?? {})) {
    const steps = STEPS[model];
    if (!steps) continue;
    const set = KINDS.map((k) => dev.profiles?.[k]);
    if (set.some((p) => !p)) continue;
    const [b, o, m] = set;
    const filled = new Map(KINDS.map((k) => [k, []]));
    const fill = (kind, p, field, value) => {
      p[field] = value;
      filled.get(kind).push(field);
      counts[`${kind} ${field}`] = (counts[`${kind} ${field}`] ?? 0) + 1;
      changed = true;
    };

    // TDP
    if (!has(m.TdpLimitWatts)) fill('MaxPerformance', m, 'TdpLimitWatts', TDP[1]);
    if (!has(o.TdpLimitWatts)) fill('Optimal', o, 'TdpLimitWatts', Math.round(((has(b.TdpLimitWatts) ? b.TdpLimitWatts : TDP[0]) + m.TdpLimitWatts) / 2));
    if (!has(b.TdpLimitWatts)) fill('MaxBattery', b, 'TdpLimitWatts', Math.max(TDP[0], Math.round(o.TdpLimitWatts * 0.7)));
    // GPU clock, top down so each stays under the one above.
    if (!has(m.GpuClockMhz)) fill('MaxPerformance', m, 'GpuClockMhz', gpuFor(model, m.TdpLimitWatts));
    if (!has(o.GpuClockMhz)) fill('Optimal', o, 'GpuClockMhz', clamp(gpuFor(model, o.TdpLimitWatts), has(b.GpuClockMhz) ? b.GpuClockMhz : 200, m.GpuClockMhz));
    if (!has(b.GpuClockMhz)) fill('MaxBattery', b, 'GpuClockMhz', Math.min(gpuFor(model, b.TdpLimitWatts), o.GpuClockMhz));
    // Frame limit
    for (const [kind, p] of [['Optimal', o], ['MaxBattery', b], ['MaxPerformance', m]]) {
      if (!has(p.FrameLimit)) fill(kind, p, 'FrameLimit', fpsFor(kind, p, steps));
    }
    // Keep the order, moving only values this script filled in.
    const order = (field) => {
      if (filled.get('Optimal').includes(field)) o[field] = clamp(o[field], b[field], m[field]);
      if (filled.get('MaxBattery').includes(field)) b[field] = Math.min(b[field], o[field]);
      if (filled.get('MaxPerformance').includes(field)) m[field] = Math.max(m[field], o[field]);
    };
    ['TdpLimitWatts', 'GpuClockMhz', 'FrameLimit'].forEach(order);
    for (const [kind, p] of [['MaxBattery', b], ['Optimal', o], ['MaxPerformance', m]]) {
      if (filled.get(kind).includes('FrameLimit')) {
        const hz = refreshFor(p.FrameLimit, model, p.RefreshRateHz);
        if (hz !== p.RefreshRateHz) fill(kind, p, 'RefreshRateHz', hz);
      }
    }
  }
  if (changed) {
    changedFiles++;
    if (!CHECK) writeFileSync(join(DIR, f), JSON.stringify(data));
  }
}
console.log(`${CHECK ? 'Would change' : 'Changed'} ${changedFiles} of ${files.length} games`);
for (const [k, n] of Object.entries(counts).sort()) console.log(`  ${k}: ${n}`);
