import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deltaFor, fitFps, launchOptionsFor, pickRefresh, planFor, presetsFor, scalingFor, FILTER, SCALER } from '../src/plan.ts';
import { PROFILE_KINDS, type DeckProfile, type GameProfiles } from '../src/shared/profiles.ts';

const base: DeckProfile = {
  FrameLimit: 40, RefreshRateHz: 40, TdpLimitWatts: 10, GpuClockMhz: 0, Scaling: 'Linear', HalfRateShading: false,
  Resolution: '1280x800', InGameSettings: [], LaunchOptions: '', ProtonVersion: 'Default', ExpectedFps: '40 fps',
  ExpectedBatteryLife: '', Notes: '',
};
const p = (o: Partial<DeckProfile>) => ({ ...base, ...o });

test('refresh rates the frame limit divides are kept', () => {
  assert.equal(pickRefresh(40, 40, 'lcd'), 40);
  assert.equal(pickRefresh(30, 60, 'lcd'), 60);
  assert.equal(pickRefresh(45, 90, 'oled'), 90);
  assert.equal(pickRefresh(0, 60, 'lcd'), 60);
});

test('uneven pairs move to the nearest refresh rate that paces evenly', () => {
  assert.equal(pickRefresh(30, 40, 'lcd'), 60);
  assert.equal(pickRefresh(30, 45, 'oled'), 60);
  assert.equal(pickRefresh(45, 60, 'lcd'), 45);
  assert.equal(pickRefresh(30, 30, 'lcd'), 60);
});

test('out-of-range values are clamped to what the Deck can do', () => {
  const lcd = planFor(p({ FrameLimit: 90, RefreshRateHz: 90, TdpLimitWatts: 20 }), 'lcd');
  assert.deepEqual([lcd.refreshHz, lcd.fpsLimit, lcd.tdpWatts], [60, 60, 15]);
  assert.match(lcd.adjusted!, /40–60 Hz/);
  const low = planFor(p({ TdpLimitWatts: 2 }), 'lcd');
  assert.equal(low.tdpWatts, 3);
});

test('no frame limit and no TDP turn those limits off', () => {
  const d = deltaFor(planFor(p({ FrameLimit: 0, TdpLimitWatts: 0, RefreshRateHz: 90 }), 'oled'));
  assert.equal(d.tdpLimitEnabled, false);
  assert.equal(d.fpsLimit, undefined);
  assert.equal(d.fpsLimitEnabled, undefined, 'the frame limit goes in its own message, after the refresh rate');
  assert.deepEqual(fitFps(0, 90, [30, 45]), { enabled: false, fps: 90 });
  assert.equal(d.tdpLimit, undefined);
  assert.equal(d.refreshHz, 90);
});

test('a preset with no TDP limit sets full power, so a lower TDP from before does not stay', () => {
  assert.equal(planFor(p({ TdpLimitWatts: 0 }), 'lcd').tdpWatts, 15);
  assert.equal(planFor(p({ TdpLimitWatts: 0 }), 'oled').tdpWatts, 15);
});

test('the frame limit fits what Steam offers at the new refresh rate', () => {
  assert.deepEqual(fitFps(40, 40, [10, 20, 40]), { enabled: false, fps: 40 }, 'a limit at the refresh rate is no limit');
  assert.deepEqual(fitFps(60, 60, [15, 20, 30, 60]), { enabled: false, fps: 60 });
  assert.deepEqual(fitFps(30, 60, [15, 20, 30, 60]), { enabled: true, fps: 30 });
  assert.deepEqual(fitFps(30, 60, []), { enabled: true, fps: 30 }, 'Steam reported no options: send the preset value');
  assert.deepEqual(fitFps(45, 90, [30, 45, 90]), { enabled: true, fps: 45 });
  assert.deepEqual(fitFps(40, 60, [15, 20, 30, 60]), { enabled: true, fps: 30 }, 'not offered: the next lower one');
  assert.deepEqual(fitFps(10, 60, [15, 20, 30, 60]), { enabled: true, fps: 15 }, 'below every option: the lowest');
});

test("Steam's own TDP limit is turned off: DeckTune sets the TDP itself", () => {
  const d = deltaFor(planFor(p({ TdpLimitWatts: 10 }), 'lcd'));
  assert.equal(d.tdpLimitEnabled, false);
  assert.equal(d.tdpLimit, undefined);
});

test('-freq in launch options follows the refresh rate DeckTune sets', () => {
  const profile = p({ FrameLimit: 30, RefreshRateHz: 40, LaunchOptions: '-nojoy -novid -freq 40 +fps_max 300' });
  assert.equal(launchOptionsFor(profile, planFor(profile, 'lcd')), '-nojoy -novid -freq 60 +fps_max 300');
  assert.equal(launchOptionsFor(p({ LaunchOptions: ' PROTON_USE_WINED3D=1 %command% ' }), planFor(base, 'lcd')), 'PROTON_USE_WINED3D=1 %command%');
});

test('scaling text maps to Steam filters', () => {
  assert.deepEqual(scalingFor('FSR, sharpness 4'), { filter: FILTER.Sharp, scaler: SCALER.Auto, sharpness: 4, scalingLabel: 'FSR, sharpness 4' });
  assert.equal(scalingFor('FSR').sharpness, 3);
  assert.equal(scalingFor('Integer').scaler, SCALER.Integer);
  assert.equal(scalingFor('Nearest').filter, FILTER.Nearest);
  assert.equal(scalingFor('Off').filter, FILTER.Linear);
  assert.equal(scalingFor('Linear').sharpness, null);
});

test('every preset DeckTune ships plans to values Steam accepts', () => {
  const dir = new URL('../../public/data/profiles/', import.meta.url);
  let checked = 0;
  for (const file of readdirSync(dir)) {
    const game = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as GameProfiles;
    for (const device of ['lcd', 'oled'] as const) {
      const found = presetsFor(game, device);
      assert.ok(found, `${file} has Deck presets`);
      for (const kind of PROFILE_KINDS) {
        const plan = planFor(found.stored.profiles[kind], device);
        const [lo, hi] = device === 'lcd' ? [40, 60] : [45, 90];
        assert.ok(plan.refreshHz >= lo && plan.refreshHz <= hi, `${file} ${device} ${kind} refresh ${plan.refreshHz}`);
        if (plan.fpsLimit > 0) assert.equal(plan.refreshHz % plan.fpsLimit, 0, `${file} ${device} ${kind} ${plan.fpsLimit}@${plan.refreshHz}`);
        assert.ok(plan.tdpWatts >= 3 && plan.tdpWatts <= 15, `${file} TDP ${plan.tdpWatts}`);
        if (plan.sharpness != null) assert.ok(plan.sharpness >= 0 && plan.sharpness <= 5);
        checked++;
      }
    }
  }
  assert.ok(checked > 1500, `checked ${checked} presets`);
});
