// Talking to Steam's Performance settings (Quick Access › Performance).
//
// Steam takes changes as a base64 CMsgSystemPerfUpdateSettings through
// SteamClient.System.Perf.UpdateSettings and reports its settings back as CMsgSystemPerfState through
// RegisterForStateChanges. Neither is documented, so this file:
//   - builds messages with Steam's own protobuf classes, found in its webpack bundle by their field
//     accessors (set_fps_limit, set_tdp_limit, ...), and falls back to perf.ts's hand encoding only
//     when they can't be found;
//   - keeps Steam's latest reported state, and after each change checks what Steam actually holds,
//     so the plugin never says "applied" for a value Steam didn't take;
//   - logs what it sent and what came back, so a failure on a real Deck can be diagnosed.
import { findModuleExport } from '@decky/ui';
import { callable } from '@decky/api';
import { encodeUpdate, FIELD_NAMES, toBase64, type PerAppDelta } from './perf';
import { fitFps } from './plan';

const backendLog = callable<[message: string], void>('log');
export const log = (message: string) => {
  console.log(`[DeckTune] ${message}`);
  void backendLog(message).catch(() => {});
};

type MessageClass = (new () => any) & { deserializeBinary?: (data: ArrayBuffer | Uint8Array) => any };

const hasMethods = (e: any, names: string[]) => {
  try {
    return typeof e === 'function' && !!e.prototype && names.every((n) => typeof e.prototype[n] === 'function');
  } catch {
    return false;
  }
};

let classes: { update?: MessageClass; settings?: MessageClass; perApp?: MessageClass; state?: MessageClass } | null = null;

function steamClasses() {
  if (classes) return classes;
  const find = (names: string[]): MessageClass | undefined => {
    try {
      return findModuleExport((e: any) => hasMethods(e, names)) ?? undefined;
    } catch {
      return undefined;
    }
  };
  classes = {
    update: find(['set_reset_to_default', 'set_settings_delta', 'set_gameid']),
    settings: find(['set_per_app', 'per_app', 'set_global']),
    perApp: find(['set_fps_limit', 'set_tdp_limit', 'set_is_fps_limit_enabled', 'set_display_refresh_manual_hz']),
    state: find(['active_profile_game_id', 'current_game_id', 'limits', 'settings']),
  };
  log(`Steam message classes: ${Object.entries(classes).map(([k, v]) => `${k}=${v ? 'found' : 'missing'}`).join(', ')}`);
  return classes;
}

export function perfAvailable(): boolean {
  return typeof SteamClient !== 'undefined' && typeof SteamClient.System?.Perf?.UpdateSettings === 'function';
}

// ── What Steam reports ──

export type SteamPerApp = Partial<PerAppDelta>;

export interface SteamState {
  currentGameId: string;
  activeProfileGameId: string;
  perApp: SteamPerApp;
  // The frame limits Steam's slider offers at the current refresh rate; empty if not reported.
  fpsOptions: number[];
  receivedAt: number;
}

let latest: SteamState | null = null;
let stateDecodeFailed = false;
const stateListeners = new Set<(s: SteamState) => void>();

// toObject() of Steam's classes uses snake_case; accept camelCase too.
const pick = (o: any, snake: string) => o?.[snake] ?? o?.[snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase())];

function readState(buffer: ArrayBuffer): SteamState | null {
  const State = steamClasses().state;
  if (!State?.deserializeBinary) return null;
  const obj = State.deserializeBinary(new Uint8Array(buffer)).toObject(false);
  const perApp = pick(pick(obj, 'settings'), 'per_app') ?? {};
  const out: SteamPerApp = {};
  for (const [key, field] of Object.entries(FIELD_NAMES) as [keyof PerAppDelta, string][]) {
    const value = pick(perApp, field);
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  const limits = pick(obj, 'limits') ?? {};
  const options = pick(limits, 'fps_limit_options') ?? limits.fpsLimitOptionsList ?? limits.fps_limit_options_list ?? [];
  return {
    currentGameId: String(pick(obj, 'current_game_id') ?? ''),
    activeProfileGameId: String(pick(obj, 'active_profile_game_id') ?? ''),
    perApp: out,
    fpsOptions: Array.isArray(options) ? options.map(Number).filter((n) => n > 0) : [],
    receivedAt: Date.now(),
  };
}

let registration: { unregister(): void } | null = null;

export function watchSteamState() {
  if (registration || typeof SteamClient?.System?.Perf?.RegisterForStateChanges !== 'function') return;
  registration = SteamClient.System.Perf.RegisterForStateChanges((buffer: ArrayBuffer) => {
    try {
      const state = readState(buffer);
      if (!state) return;
      latest = state;
      stateListeners.forEach((l) => l(state));
    } catch (e) {
      if (!stateDecodeFailed) log(`Couldn't read Steam's performance state: ${e}`);
      stateDecodeFailed = true;
    }
  });
}

export function stopWatchingSteamState() {
  registration?.unregister();
  registration = null;
}

export const steamState = () => latest;
export function onSteamState(listener: (s: SteamState) => void) {
  stateListeners.add(listener);
  return () => void stateListeners.delete(listener);
}

// ── Sending changes ──

function buildWithSteamClasses(gameId: string, change: { reset: true } | { perApp: PerAppDelta }): string | null {
  const { update: Update, settings: Settings, perApp: PerApp } = steamClasses();
  if (!Update || !Settings || !PerApp) return null;
  const msg = new Update();
  msg.set_gameid(gameId);
  if ('reset' in change) {
    msg.set_reset_to_default(true);
  } else {
    const perApp = new PerApp();
    for (const [key, value] of Object.entries(change.perApp) as [keyof PerAppDelta, number | boolean][]) {
      const setter = perApp[`set_${FIELD_NAMES[key]}`];
      if (typeof setter === 'function') setter.call(perApp, value);
      else log(`Steam's message has no field ${FIELD_NAMES[key]}; skipped`);
    }
    const settings = new Settings();
    settings.set_per_app(perApp);
    msg.set_settings_delta(settings);
  }
  return typeof msg.serializeBase64String === 'function' ? msg.serializeBase64String() : toBase64(msg.serializeBinary());
}

async function send(gameId: string, change: { reset: true } | { perApp: PerAppDelta }) {
  if (!perfAvailable()) throw new Error('This Steam version has no performance settings to change.');
  let base64: string | null = null;
  try {
    base64 = buildWithSteamClasses(gameId, change);
  } catch (e) {
    log(`Steam's own message classes failed (${e}); using DeckTune's encoding`);
  }
  base64 ??= toBase64(encodeUpdate(Number(gameId), change));
  log(`UpdateSettings game ${gameId} ${JSON.stringify(change)} → ${base64}`);
  await SteamClient.System.Perf.UpdateSettings(base64);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Which of the sent values Steam holds now, for the game's profile.
function mismatches(sent: PerAppDelta, state: SteamState | null): (keyof PerAppDelta)[] | null {
  if (!state) return null;
  const held = state.perApp as Record<string, unknown>;
  return (Object.keys(sent) as (keyof PerAppDelta)[]).filter((k) => {
    if (k === 'perGameProfile' || k === 'tdpLimit' || k === 'tdpLimitEnabled') return false; // TDP is the backend's job
    if (k === 'fpsLimit' && sent.fpsLimitEnabled === false) return false; // no limit: the number doesn't matter
    if (held[k] === undefined) return false; // Steam didn't report it; can't judge
    return held[k] !== sent[k];
  });
}

// Waits for a state Steam reports after `since` that satisfies `ok`, or returns the latest one.
async function waitForState(since: number, ok: (s: SteamState) => boolean = () => true, ms = 2000): Promise<SteamState | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (latest && latest.receivedAt > since && ok(latest)) return latest;
    await pause(100);
  }
  return latest;
}

export type SteamResult =
  | { status: 'confirmed'; fps: number }
  | { status: 'unconfirmed'; fps: number } // sent, but Steam's state can't be read to check
  | { status: 'rejected'; fps: number; fields: (keyof PerAppDelta)[] };

// Steam ties the frame limit to the refresh rate: changing the refresh rate resets the limit, and
// the limit slider only takes the values it offers at the current rate. Sending both in one message
// (as 0.3 did) let Steam apply the refresh rate after the limit and drop it. So this goes in steps:
//   1. turn on the game's own profile,
//   2. send the refresh rate and the other settings, and wait until Steam reports the new rate,
//   3. send the frame limit, fitted to the limits Steam now offers,
//   4. check what Steam holds, and if it didn't take, try once more under the game id Steam reports.
export async function applyToSteam(appId: number, delta: PerAppDelta, wantedFps: number): Promise<SteamResult> {
  watchSteamState();
  const ids = [String(appId)];
  let result: SteamResult = { status: 'unconfirmed', fps: wantedFps };
  for (let attempt = 0; attempt < 2; attempt++) {
    const gameId = ids[attempt];
    if (!gameId) break;
    let since = Date.now();
    await send(gameId, { perApp: { perGameProfile: true } });
    await waitForState(since, (s) => s.perApp.perGameProfile === true, 800);

    since = Date.now();
    await send(gameId, { perApp: delta });
    const atRefresh = await waitForState(since, (s) => delta.refreshHz == null || s.perApp.refreshHz === delta.refreshHz);
    await pause(250); // let Steam finish recomputing its frame limit options for the new rate

    const refresh = latest?.perApp.refreshHz ?? delta.refreshHz ?? 60;
    const fit = fitFps(wantedFps, refresh, latest?.fpsOptions ?? atRefresh?.fpsOptions ?? []);
    const fpsDelta: PerAppDelta = fit.enabled ? { fpsLimitEnabled: true, fpsLimit: fit.fps } : { fpsLimitEnabled: false };
    log(`Frame limit: wanted ${wantedFps} at ${refresh} Hz, Steam offers [${(latest?.fpsOptions ?? []).join(', ')}] → ${JSON.stringify(fpsDelta)}`);
    since = Date.now();
    await send(gameId, { perApp: fpsDelta });
    const state = await waitForState(since, (s) => (mismatches(fpsDelta, s) ?? []).length === 0);

    const wrong = mismatches({ ...delta, ...fpsDelta }, state);
    log(`Steam reports after apply: ${JSON.stringify(state)}`);
    result = wrong == null ? { status: 'unconfirmed', fps: fit.fps } : wrong.length === 0 ? { status: 'confirmed', fps: fit.fps } : { status: 'rejected', fps: fit.fps, fields: wrong };
    if (result.status !== 'rejected') return result;
    for (const id of [state?.activeProfileGameId, state?.currentGameId]) {
      if (id && id !== '0' && !ids.includes(id)) ids.push(id);
    }
  }
  return result;
}

export async function resetSteam(appId: number) {
  await send(String(appId), { reset: true });
}
