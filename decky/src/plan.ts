// Turns a DeckTune preset into values Steam's Performance menu accepts on this Deck, and the short
// texts the plugin shows. The preset data and its battery and fps wording come from the website's
// own code (src/shared, copied from ../src/lib), so the plugin says what the game page says.
import type { DeckProfile, GameProfiles, ProfileKind, StoredDevice } from './shared/profiles';
import { formatFps } from './shared/fps';
import { batteryRange, deckDrawWatts } from './shared/battery';
import { resolveModel, usableWh } from './shared/handhelds';
import type { PerAppDelta } from './perf';

export type DeckId = 'lcd' | 'oled';
export const SITE = 'https://ferencmolnar24.github.io/decktune';
export const KIND_LABEL: Record<ProfileKind, string> = { MaxBattery: 'Max Battery', Optimal: 'Optimal', MaxPerformance: 'Max Performance' };
export const DECK_NAME: Record<DeckId, string> = { lcd: 'Steam Deck LCD', oled: 'Steam Deck OLED' };

// Steam's split scaling: ESplitScalingFilter and ESplitScalingScaler.
export const FILTER = { Linear: 1, Nearest: 2, Sharp: 3 } as const;
export const SCALER = { Auto: 1, Integer: 2 } as const;

// The manual refresh range of each screen, and Steam's TDP slider.
const REFRESH: Record<DeckId, [number, number]> = { lcd: [40, 60], oled: [45, 90] };
const TDP: [number, number] = [3, 15];

export interface DeckPlan {
  refreshHz: number;
  fpsLimit: number; // 0: no limit
  tdpWatts: number; // 3–15 W; a preset without a limit gets the full 15 W
  halfRateShading: boolean;
  filter: number;
  scaler: number;
  sharpness: number | null;
  scalingLabel: string;
  // What DeckTune changed from the preset to fit this screen, in a sentence, or null.
  adjusted: string | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// A frame limit only paces evenly at a refresh rate it divides. Keeps the preset's rate when it
// does, and otherwise takes the nearest rate on this screen that does (the lower one on a tie,
// which saves power).
export function pickRefresh(fps: number, wanted: number, device: DeckId): number {
  const [lo, hi] = REFRESH[device];
  const want = clamp(wanted > 0 ? Math.round(wanted) : hi, lo, hi);
  if (fps <= 0 || want % fps === 0) return want;
  let best: number | null = null;
  for (let r = lo; r <= hi; r++) {
    if (r % fps === 0 && (best == null || Math.abs(r - want) < Math.abs(best - want))) best = r;
  }
  return best ?? want;
}

export function scalingFor(text: string): Pick<DeckPlan, 'filter' | 'scaler' | 'sharpness' | 'scalingLabel'> {
  const t = (text ?? '').trim();
  if (/^(fsr|nis)/i.test(t)) {
    const n = t.match(/sharpness\s*(\d+)/i);
    const sharpness = clamp(n ? parseInt(n[1], 10) : 3, 0, 5);
    return { filter: FILTER.Sharp, scaler: SCALER.Auto, sharpness, scalingLabel: `FSR, sharpness ${sharpness}` };
  }
  if (/integer/i.test(t)) return { filter: FILTER.Nearest, scaler: SCALER.Integer, sharpness: null, scalingLabel: 'Integer' };
  if (/nearest|pixel/i.test(t)) return { filter: FILTER.Nearest, scaler: SCALER.Auto, sharpness: null, scalingLabel: 'Nearest' };
  return { filter: FILTER.Linear, scaler: SCALER.Auto, sharpness: null, scalingLabel: 'Linear' };
}

export function planFor(p: DeckProfile, device: DeckId): DeckPlan {
  const [lo, hi] = REFRESH[device];
  let fps = p.FrameLimit > 0 ? Math.round(p.FrameLimit) : 0;
  const refreshHz = pickRefresh(fps, p.RefreshRateHz, device);
  if (fps > refreshHz) fps = refreshHz;
  // A preset with no TDP limit means full power: the Deck's maximum, not "leave it", or the last
  // preset's lower TDP would stay in place.
  const tdpWatts = p.TdpLimitWatts > 0 ? clamp(Math.round(p.TdpLimitWatts), TDP[0], TDP[1]) : TDP[1];

  let adjusted: string | null = null;
  const asked = Math.round(p.RefreshRateHz);
  if (asked > 0 && asked !== refreshHz) {
    adjusted = fps > 0 && asked % fps !== 0 && asked >= lo && asked <= hi
      ? `${fps} fps doesn't pace evenly at ${asked} Hz, so DeckTune sets ${refreshHz} Hz.`
      : `This screen runs at ${lo}–${hi} Hz, so DeckTune sets ${refreshHz} Hz instead of ${asked} Hz.`;
  }

  return { refreshHz, fpsLimit: fps, tdpWatts, halfRateShading: !!p.HalfRateShading, ...scalingFor(p.Scaling), adjusted };
}

// Everything but the frame limit, which steam.ts sends after Steam has moved to this refresh rate.
export function deltaFor(plan: DeckPlan): PerAppDelta {
  return {
    refreshHz: plan.refreshHz,
    // DeckTune sets the TDP itself (the backend). Steam's own per-game TDP limit stays off, or Steam
    // would force its value at every launch, even after the player takes the TDP back.
    tdpLimitEnabled: false,
    halfRateShading: plan.halfRateShading,
    scalingFilter: plan.filter,
    scalingScaler: plan.scaler,
    ...(plan.sharpness != null ? { fsrSharpness: plan.sharpness } : {}),
  };
}

// The frame limit to send once Steam is at `refreshHz`. Steam's slider only offers the limits it
// reports for the current refresh rate (`options`, empty when it reported none), and quietly
// changes any other value. A limit at or above the refresh rate is no limit at all, because the
// screen already caps the game there, so it goes as "limit off".
export function fitFps(wanted: number, refreshHz: number, options: number[]): { enabled: boolean; fps: number } {
  if (wanted <= 0 || wanted >= refreshHz) return { enabled: false, fps: Math.min(Math.max(wanted, 0), refreshHz) || refreshHz };
  const offered = options.filter((o) => o > 0 && o < refreshHz).sort((a, b) => a - b);
  if (!offered.length || offered.includes(wanted)) return { enabled: true, fps: wanted };
  const below = offered.filter((o) => o <= wanted);
  return { enabled: true, fps: below.length ? below[below.length - 1] : offered[0] };
}

// The preset's launch options, with a Source/GoldSrc "-freq N" matched to the refresh rate DeckTune
// actually sets.
export function launchOptionsFor(p: DeckProfile, plan: DeckPlan): string {
  return (p.LaunchOptions ?? '').trim().replace(/(^|\s)-freq\s+\d+/gi, (_, lead) => `${lead}-freq ${plan.refreshHz}`);
}

// "40 fps · 40 Hz · 9 W"
export function planSummary(plan: DeckPlan): string {
  return [plan.fpsLimit > 0 ? `${plan.fpsLimit} fps` : 'No fps limit', `${plan.refreshHz} Hz`, plan.tdpWatts > 0 ? `${plan.tdpWatts} W` : 'No TDP limit'].join(' · ');
}

// This Deck's presets, or the other Deck's when the game has none for this one yet.
export function presetsFor(game: GameProfiles, device: DeckId): { from: DeckId; stored: StoredDevice } | null {
  const own = game.devices[device];
  if (own) return { from: device, stored: own };
  const other: DeckId = device === 'lcd' ? 'oled' : 'lcd';
  const theirs = game.devices[other];
  return theirs ? { from: other, stored: theirs } : null;
}

export function expectedFps(p: DeckProfile, device: DeckId): string {
  return formatFps(p.ExpectedFps, p.FrameLimit, device);
}

// A stock battery at full health; the website adjusts for the visitor's model and health.
export function batteryText(p: DeckProfile, device: DeckId): string {
  return batteryRange(usableWh(resolveModel('', device), 100), deckDrawWatts(p, device));
}
