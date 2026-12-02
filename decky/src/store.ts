// What the plugin remembers (kept by the Python backend in Decky's settings folder), which Deck
// this is, and the presets it fetched from the DeckTune website.
import { callable, fetchNoCors } from '@decky/api';
import { useEffect, useState } from 'react';
import type { GameProfiles, ProfileKind } from './shared/profiles';
import { SITE, type DeckId } from './plan';

export interface Settings {
  // The preset applied to each game, by app id.
  applied: Record<string, ProfileKind>;
  // Apply a preset to games DeckTune hasn't set yet, when they start.
  auto: boolean;
  autoKind: ProfileKind;
  // A game's launch options from before DeckTune replaced them, to put back.
  launchBackup: Record<string, string>;
  // The TDP (W) and fixed GPU clock (MHz, 0 = automatic) the backend holds while each game runs.
  power: Record<string, PowerTarget>;
}

export interface PowerTarget { tdp: number; gpu: number }
export interface PowerResult { tdp: number | null; gpu: number | null; errors: string[] }
export interface PowerReadout { caps: number[]; gpuLevel: string | null; target: PowerTarget | null }

const DEFAULTS: Settings = { applied: {}, auto: false, autoKind: 'Optimal', launchBackup: {}, power: {} };

const getSettings = callable<[], Partial<Settings>>('get_settings');
const setSettings = callable<[settings: Settings], boolean>('set_settings');
const getDevice = callable<[], { model: DeckId | null; product: string }>('get_device');
export const setPower = callable<[tdp: number, gpu: number], PowerResult>('set_power');
export const clearPower = callable<[], boolean>('clear_power');
export const getPower = callable<[], PowerReadout>('get_power');

let settings: Settings | null = null;
let loading: Promise<Settings> | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(): Promise<Settings> {
  if (settings) return Promise.resolve(settings);
  loading ??= getSettings()
    .then((s) => ({ ...DEFAULTS, ...s, power: { ...(s.power ?? {}) } }))
    .catch(() => ({ ...DEFAULTS }))
    .then((s) => (settings = s));
  return loading;
}

export async function updateSettings(change: (s: Settings) => Settings): Promise<void> {
  const next = change(await loadSettings());
  settings = next;
  listeners.forEach((l) => l(next));
  await setSettings(next);
}

export function useSettings(): Settings | null {
  const [value, setValue] = useState<Settings | null>(settings);
  useEffect(() => {
    listeners.add(setValue);
    loadSettings().then(setValue);
    return () => void listeners.delete(setValue);
  }, []);
  return value;
}

let device: Promise<{ model: DeckId | null; product: string }> | null = null;
export const loadDevice = () => (device ??= getDevice().catch(() => ({ model: null, product: '' })));

export function useDevice() {
  const [value, setValue] = useState<{ model: DeckId | null; product: string } | undefined>();
  useEffect(() => void loadDevice().then(setValue), []);
  return value;
}

// null: DeckTune has no presets for this game.
const games = new Map<number, GameProfiles | null>();

export async function loadGame(appId: number): Promise<GameProfiles | null> {
  if (games.has(appId)) return games.get(appId)!;
  const res = await fetchNoCors(`${SITE}/data/profiles/${appId}.json`);
  if (res.status === 404) {
    games.set(appId, null);
    return null;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const game = (await res.json()) as GameProfiles;
  games.set(appId, game);
  return game;
}
