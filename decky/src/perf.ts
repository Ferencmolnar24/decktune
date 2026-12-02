// Steam's own per-game performance settings: the sliders in Quick Access › Performance. Steam takes
// changes as a base64 CMsgSystemPerfUpdateSettings protobuf through SteamClient.System.Perf, and
// keeps them in the game's per-game profile, so a preset applied once stays with that game.
//
// Field numbers are from Steam's webui/common.proto (SteamDatabase/Protobufs):
//   CMsgSystemPerfUpdateSettings { 1 gameid uint64, 2 reset_to_default bool, 3 settings_delta CMsgSystemPerfSettings }
//   CMsgSystemPerfSettings       { 1 global, 2 per_app CMsgSystemPerfSettingsPerApp }
//   CMsgSystemPerfSettingsPerApp { 2 fps_limit, 3 is_variable_resolution_enabled (half-rate shading),
//     5 tdp_limit, 9 fsr_sharpness, 10 is_fps_limit_enabled, 11 is_tdp_limit_enabled,
//     13 display_refresh_manual_hz, 14 is_game_perf_profile_enabled, 24 split_scaling_filter,
//     25 split_scaling_scaler }
// Only the fields set here are sent; Steam leaves every other setting as it was.

export interface PerAppDelta {
  fpsLimit?: number;
  fpsLimitEnabled?: boolean;
  halfRateShading?: boolean;
  tdpLimit?: number;
  tdpLimitEnabled?: boolean;
  fsrSharpness?: number;
  refreshHz?: number;
  perGameProfile?: boolean;
  scalingFilter?: number;
  scalingScaler?: number;
}

const FIELDS: [keyof PerAppDelta, number][] = [
  ['fpsLimit', 2],
  ['halfRateShading', 3],
  ['tdpLimit', 5],
  ['fsrSharpness', 9],
  ['fpsLimitEnabled', 10],
  ['tdpLimitEnabled', 11],
  ['refreshHz', 13],
  ['perGameProfile', 14],
  ['scalingFilter', 24],
  ['scalingScaler', 25],
];

function varint(value: number, out: number[]) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`Not a protobuf varint: ${value}`);
  let v = value;
  while (v > 0x7f) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
}

const key = (field: number, wire: 0 | 2, out: number[]) => varint(field * 8 + wire, out);

function scalar(field: number, value: number | boolean, out: number[]) {
  key(field, 0, out);
  varint(typeof value === 'boolean' ? (value ? 1 : 0) : value, out);
}

function message(field: number, body: number[], out: number[]) {
  key(field, 2, out);
  varint(body.length, out);
  out.push(...body);
}

export function encodePerApp(delta: PerAppDelta): number[] {
  const out: number[] = [];
  for (const [name, field] of FIELDS) {
    const value = delta[name];
    if (value !== undefined) scalar(field, value, out);
  }
  return out;
}

export function encodeUpdate(gameId: number, change: { reset: true } | { perApp: PerAppDelta }): Uint8Array {
  const out: number[] = [];
  scalar(1, gameId, out);
  if ('reset' in change) {
    scalar(2, true, out);
  } else {
    const settings: number[] = [];
    message(2, encodePerApp(change.perApp), settings);
    message(3, settings, out);
  }
  return Uint8Array.from(out);
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function perfAvailable(): boolean {
  return typeof SteamClient !== 'undefined' && typeof SteamClient.System?.Perf?.UpdateSettings === 'function';
}

async function send(bytes: Uint8Array) {
  if (!perfAvailable()) throw new Error('This Steam version has no performance settings to change.');
  await SteamClient.System.Perf.UpdateSettings(toBase64(bytes));
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Turns on the game's own profile first, so the values land in it rather than in the global one.
export async function applyToSteam(appId: number, delta: PerAppDelta) {
  await send(encodeUpdate(appId, { perApp: { perGameProfile: true } }));
  await pause(200);
  await send(encodeUpdate(appId, { perApp: delta }));
}

export async function resetSteam(appId: number) {
  await send(encodeUpdate(appId, { reset: true }));
}
