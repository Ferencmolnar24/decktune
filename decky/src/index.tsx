import {
  ButtonItem,
  ConfirmModal,
  DropdownItem,
  Field,
  Navigation,
  PanelSection,
  PanelSectionRow,
  Router,
  showModal,
  SliderField,
  staticClasses,
  ToggleField,
} from '@decky/ui';
import { addEventListener, definePlugin, removeEventListener, toaster } from '@decky/api';
import { useEffect, useState, type ReactNode } from 'react';
import { PROFILE_KINDS, type DeckProfile, type GameProfiles, type ProfileKind } from './shared/profiles';
import {
  batteryText, DECK_NAME, deltaFor, expectedFps, KIND_LABEL, launchOptionsFor, planFor, presetsFor, SITE, type DeckId, type DeckPlan,
} from './plan';
import {
  applyToSteam, log, onSteamState, perfAvailable, resetSteam, steamState, stopWatchingSteamState, watchSteamState, type SteamResult,
} from './steam';
import {
  clearPower, getPower, loadDevice, loadGame, loadSettings, setPower, updateSettings, useDevice, useSettings,
  type PowerReadout, type PowerResult, type Settings,
} from './store';

interface RunningGame { appId: number; name: string }

function runningGame(): RunningGame | null {
  const app = Router.MainRunningApp;
  return app ? { appId: Number(app.appid), name: app.display_name } : null;
}

function useRunningGame(): RunningGame | null {
  const [game, setGame] = useState(runningGame);
  useEffect(() => {
    const reg = SteamClient.GameSessions.RegisterForAppLifetimeNotifications(() => {
      // Steam updates its running app a moment after the notification.
      setTimeout(() => setGame(runningGame()), 800);
    });
    return () => reg.unregister();
  }, []);
  return game;
}

interface Outcome { plan: DeckPlan; power: PowerResult; steam: SteamResult | 'failed' }

// TDP and GPU clock go through the backend, straight to the Deck's power controls (as
// SimpleDeckyTDP does); frame limit, refresh rate and scaling go to Steam's per-game profile.
async function apply(game: RunningGame, device: DeckId, profile: DeckProfile, kind: ProfileKind): Promise<Outcome> {
  const plan = planFor(profile, device);
  const target = { tdp: plan.tdpWatts, gpu: profile.GpuClockMhz > 0 ? profile.GpuClockMhz : 0 };
  const power = await setPower(target.tdp, target.gpu).catch((e): PowerResult => ({ tdp: null, gpu: null, errors: [String(e)] }));
  let steam: Outcome['steam'];
  try {
    steam = await applyToSteam(game.appId, deltaFor(plan), plan.fpsLimit);
  } catch (e) {
    log(`Steam apply failed: ${e}`);
    steam = 'failed';
  }
  log(`Applied ${kind} to ${game.appId}: power ${JSON.stringify(power)}, Steam ${JSON.stringify(steam)}`);
  await updateSettings((s) => ({ ...s, applied: { ...s.applied, [game.appId]: kind }, power: { ...s.power, [game.appId]: target } }));
  return { plan, power, steam };
}

// Says what really took effect, never more.
function report(kind: ProfileKind, name: string, { plan, power, steam }: Outcome, auto = false) {
  const set = [power.tdp ? `${power.tdp} W TDP` : null, power.gpu ? `GPU ${power.gpu} MHz` : null].filter(Boolean).join(', ');
  const fps = steam !== 'failed' ? steam.fps : plan.fpsLimit;
  const steamPart = `${fps > 0 ? `${fps} fps` : 'no fps limit'} at ${plan.refreshHz} Hz`;
  const title = `${auto ? 'DeckTune: ' : ''}${KIND_LABEL[kind]}`;
  const problems = power.errors.length ? ` Couldn't set: ${power.errors.join(', ')}.` : '';
  if (steam === 'failed' || steam.status === 'rejected') {
    toaster.toast({ title: `${title} partly applied`, body: `${set ? `${set} set. ` : ''}Steam didn't take ${steamPart}: set it in Performance.${problems}` });
  } else if (steam.status === 'confirmed') {
    toaster.toast({ title: `${title} applied`, body: `${name}: ${steamPart}${set ? `, ${set}` : ''}.${problems}` });
  } else {
    toaster.toast({ title: `${title} applied`, body: `${set ? `${set} set. ` : ''}Check Performance shows ${steamPart}.${problems}` });
  }
}

// Holds the TDP and GPU clock DeckTune set for this game, or lets go when it has none.
async function holdPowerFor(appId: number | null) {
  const s = await loadSettings();
  const target = appId != null ? s.power[appId] : undefined;
  try {
    if (target) await setPower(target.tdp, target.gpu);
    else await clearPower();
  } catch (e) {
    log(`holdPowerFor ${appId}: ${e}`);
  }
}

// Undoes everything DeckTune did for a game: its TDP and GPU clock, what it remembers, and the
// game's Steam Performance settings.
async function forgetGame(appId: number, name: string) {
  try {
    const running = runningGame();
    if (!running || running.appId === appId) await clearPower();
    await updateSettings((s) => {
      const { [appId]: _, ...applied } = s.applied;
      const { [appId]: __, ...power } = s.power;
      return { ...s, applied, power };
    });
    await resetSteam(appId);
    toaster.toast({ title: 'Back to Steam defaults', body: name });
  } catch (e) {
    log(`forgetGame ${appId}: ${e}`);
    toaster.toast({ title: 'DeckTune', body: "Couldn't reset Steam's performance settings." });
  }
}

const gameName = (appId: number) => window.appStore?.GetAppOverviewByAppID(appId)?.display_name ?? `App ${appId}`;

const openSite = (path: string) => {
  Navigation.CloseSideMenus();
  Navigation.NavigateToExternalWeb(`${SITE}/#${path}`);
};

function Note({ children }: { children: ReactNode }) {
  return (
    <PanelSectionRow>
      <Field focusable={false} description={children} />
    </PanelSectionRow>
  );
}

function Content() {
  const device = useDevice();
  const game = useRunningGame();
  const settings = useSettings();

  if (!device || !settings) return <PanelSection><Note>Loading…</Note></PanelSection>;
  if (!device.model) {
    return (
      <PanelSection title="Steam Deck only">
        <Note>
          DeckTune sets Steam Deck presets, and this handheld{device.product ? ` (${device.product})` : ''} isn't a Steam Deck. Its presets are on the website.
        </Note>
        <PanelSectionRow><ButtonItem layout="below" onClick={() => openSite('/')}>Open DeckTune website</ButtonItem></PanelSectionRow>
      </PanelSection>
    );
  }
  return (
    <>
      {!perfAvailable() && (
        <PanelSection><Note>This version of Steam doesn't let plugins change its Performance settings, so DeckTune sets the TDP and GPU clock only. Set the frame limit and refresh rate by hand.</Note></PanelSection>
      )}
      {game
        ? <GamePresets key={game.appId} game={game} device={device.model} settings={settings} />
        : (
          <>
            <PanelSection title="No game running">
              <Note>Start a game, then open DeckTune here to apply its preset. DeckTune remembers it for that game.</Note>
            </PanelSection>
            <SavedGames settings={settings} />
          </>
        )}
      <AutoApply settings={settings} />
    </>
  );
}

function GamePresets({ game, device, settings }: { game: RunningGame; device: DeckId; settings: Settings }) {
  const [data, setData] = useState<GameProfiles | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const applied = settings.applied[game.appId];
  const [viewing, setViewing] = useState<ProfileKind>(applied ?? 'Optimal');

  useEffect(() => {
    setFailed(false);
    loadGame(game.appId).then(setData, () => setFailed(true));
  }, [game.appId, attempt]);

  if (failed) {
    return (
      <PanelSection title={game.name}>
        <Note>Couldn't reach DeckTune. Check the Deck's internet connection and try again.</Note>
        <PanelSectionRow><ButtonItem layout="below" onClick={() => setAttempt((n) => n + 1)}>Try again</ButtonItem></PanelSectionRow>
      </PanelSection>
    );
  }
  if (data === undefined) return <PanelSection title={game.name}><Note>Looking up presets…</Note></PanelSection>;

  const found = data ? presetsFor(data, device) : null;
  if (!found) {
    return (
      <PanelSection title={game.name}>
        <Note>DeckTune has no presets for this game yet. Players' reports and a guide to tuning it yourself are on the website.</Note>
        <PanelSectionRow><ButtonItem layout="below" onClick={() => openSite(`/game/${game.appId}`)}>Open on DeckTune</ButtonItem></PanelSectionRow>
      </PanelSection>
    );
  }

  const set = found.stored.profiles;
  const onApply = async (kind: ProfileKind) => {
    setBusy(true);
    try {
      const outcome = await apply(game, device, set[kind], kind);
      setViewing(kind);
      report(kind, game.name, outcome);
    } catch (e) {
      log(`Apply failed: ${e}`);
      toaster.toast({ title: 'DeckTune', body: "Couldn't apply the preset. Try again, or set it by hand." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PanelSection title={game.name}>
        {found.from !== device && <Note>No {DECK_NAME[device]} presets yet, so these are the {DECK_NAME[found.from]}'s, fitted to your screen.</Note>}
        {PROFILE_KINDS.map((kind) => (
          <PanelSectionRow key={kind}>
            <ButtonItem
              label={applied === kind ? `${KIND_LABEL[kind]} ✓` : KIND_LABEL[kind]}
              description={`${expectedFps(set[kind], device)} · ${batteryText(set[kind], device)}`}
              disabled={busy}
              onClick={() => onApply(kind)}
            >
              {applied === kind ? 'Applied' : 'Apply'}
            </ButtonItem>
          </PanelSectionRow>
        ))}
        <Note>DeckTune sets the TDP and GPU clock itself while this game runs, and the frame limit, refresh rate and scaling in Steam's per-game profile. Battery times are estimates.</Note>
      </PanelSection>
      <RightNow appId={game.appId} />
      <Details game={game} device={device} profile={set[viewing]} kind={viewing} onKind={setViewing} settings={settings} />
    </>
  );
}

function Details({ game, device, profile, kind, onKind, settings }: {
  game: RunningGame; device: DeckId; profile: DeckProfile; kind: ProfileKind; onKind: (k: ProfileKind) => void; settings: Settings;
}) {
  const plan = planFor(profile, device);
  const backup = settings.launchBackup[game.appId];
  // Steam takes a moment to report changed launch options; redraw once it has.
  const [, redraw] = useState(0);
  const redrawSoon = () => setTimeout(() => redraw((n) => n + 1), 400);
  const current = window.appDetailsStore?.GetAppDetails(game.appId)?.strLaunchOptions ?? '';
  const wanted = launchOptionsFor(profile, plan);
  const inGame = profile.InGameSettings ?? [];

  const setLaunchOptions = () => showModal(
    <ConfirmModal
      strTitle="Use DeckTune's launch options?"
      strDescription={`They take effect the next time ${game.name} starts. Current: ${current || '(none)'}. New: ${wanted}. You can put yours back here.`}
      strOKButtonText="Use them"
      onOK={async () => {
        await updateSettings((s) => ({ ...s, launchBackup: { ...s.launchBackup, [game.appId]: s.launchBackup[game.appId] ?? current } }));
        SteamClient.Apps.SetAppLaunchOptions(game.appId, wanted);
        redrawSoon();
        toaster.toast({ title: 'Launch options set', body: `${game.name}: restart the game to use them.` });
      }}
    />,
  );

  const restoreLaunchOptions = async () => {
    SteamClient.Apps.SetAppLaunchOptions(game.appId, backup ?? '');
    await updateSettings((s) => {
      const { [game.appId]: _, ...rest } = s.launchBackup;
      return { ...s, launchBackup: rest };
    });
    redrawSoon();
    toaster.toast({ title: 'Launch options restored', body: game.name });
  };

  const reset = () => showModal(
    <ConfirmModal
      strTitle="Reset to Steam's defaults?"
      strDescription={`Steam's Performance settings for ${game.name} go back to its defaults, whatever set them. You can apply a preset again at any time.`}
      strOKButtonText="Reset"
      onOK={() => forgetGame(game.appId, game.name)}
    />,
  );

  return (
    <PanelSection title="Details">
      <PanelSectionRow>
        <DropdownItem
          label="Preset"
          rgOptions={PROFILE_KINDS.map((k) => ({ data: k, label: KIND_LABEL[k] }))}
          selectedOption={kind}
          onChange={(o) => onKind(o.data as ProfileKind)}
        />
      </PanelSectionRow>
      <Note>{profile.Notes}</Note>

      <PanelSectionRow><Field label="DeckTune sets" focusable={false} bottomSeparator="none" /></PanelSectionRow>
      <PanelSectionRow><Field label="Refresh rate" focusable={false}>{plan.refreshHz} Hz</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Frame limit" focusable={false}>{plan.fpsLimit > 0 ? `${plan.fpsLimit} fps` : 'Off'}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="TDP limit" focusable={false}>{profile.TdpLimitWatts > 0 ? `${plan.tdpWatts} W` : `${plan.tdpWatts} W (full power)`}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="GPU clock" focusable={false}>{profile.GpuClockMhz > 0 ? `${profile.GpuClockMhz} MHz` : 'Automatic'}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Scaling" focusable={false}>{plan.scalingLabel}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Half-rate shading" focusable={false}>{plan.halfRateShading ? 'On' : 'Off'}</Field></PanelSectionRow>
      {plan.adjusted && <Note>{plan.adjusted}</Note>}

      <PanelSectionRow><Field label="Set these yourself" focusable={false} bottomSeparator="none" /></PanelSectionRow>
      {profile.ProtonVersion && !/^default/i.test(profile.ProtonVersion) && (
        <PanelSectionRow><Field label="Compatibility" focusable={false} description="Game properties › Compatibility">{profile.ProtonVersion}</Field></PanelSectionRow>
      )}
      {profile.Resolution && !inGame.some((s) => /resolution/i.test(s.Name)) && (
        <PanelSectionRow><Field label="Resolution" focusable={false}>{profile.Resolution}</Field></PanelSectionRow>
      )}
      {inGame.map((s) => (
        <PanelSectionRow key={s.Name}><Field label={s.Name} focusable={false}>{s.Value}</Field></PanelSectionRow>
      ))}

      {wanted && (
        <>
          <PanelSectionRow><Field label="Launch options" focusable={false} description={wanted} /></PanelSectionRow>
          {current.trim() !== wanted && (
            <PanelSectionRow><ButtonItem layout="below" onClick={setLaunchOptions}>Use these launch options</ButtonItem></PanelSectionRow>
          )}
        </>
      )}
      {backup !== undefined && (
        <PanelSectionRow><ButtonItem layout="below" onClick={restoreLaunchOptions}>Put my launch options back</ButtonItem></PanelSectionRow>
      )}

      <PanelSectionRow><ButtonItem layout="below" onClick={() => openSite(`/game/${game.appId}`)}>Open on DeckTune</ButtonItem></PanelSectionRow>
      <PanelSectionRow><ButtonItem layout="below" onClick={reset}>Reset to Steam's defaults</ButtonItem></PanelSectionRow>
    </PanelSection>
  );
}

// What's in effect now, read back from the Deck and from Steam, so a preset can be checked.
function RightNow({ appId }: { appId: number }) {
  const [state, setState] = useState(steamState);
  const [power, setPowerState] = useState<PowerReadout | null>(null);
  useEffect(() => {
    const off = onSteamState(setState);
    const read = () => void getPower().then(setPowerState, () => {});
    read();
    const timer = setInterval(read, 2000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);
  const perApp = state?.perApp;
  const ours = state && (state.activeProfileGameId === String(appId) || state.currentGameId === String(appId));
  const gpu = power?.gpuLevel === 'manual' ? 'Fixed' : power?.gpuLevel ? 'Automatic' : 'Unknown';
  const held = power?.target?.tdp ? power.target : null;
  const caps = power?.caps ?? [];
  // While DeckTune holds a TDP the slider sets it; otherwise moving it starts holding.
  const setTdp = async (watts: number) => {
    const gpuClock = held?.gpu ?? 0;
    const result = await setPower(watts, gpuClock);
    setPowerState(await getPower());
    if (result.tdp) {
      await updateSettings((s) => ({ ...s, power: { ...s.power, [appId]: { tdp: result.tdp!, gpu: gpuClock } } }));
    }
  };
  const letGo = async () => {
    await clearPower();
    await updateSettings((s) => {
      const { [appId]: _, ...rest } = s.power;
      return { ...s, power: rest };
    });
    setPowerState(await getPower());
    toaster.toast({ title: 'DeckTune', body: "Steam controls the TDP and GPU clock again for this game." });
  };
  return (
    <PanelSection title="Right now">
      {caps.length ? (
        <PanelSectionRow>
          <SliderField
            label="TDP"
            description={held
              ? 'DeckTune holds this while the game runs. Moving Steam\'s own TDP slider takes over from DeckTune.'
              : 'Steam or another plugin controls this now. Moving the slider lets DeckTune hold it for this game.'}
            value={held ? held.tdp : Math.round(caps[0])}
            min={3}
            max={15}
            step={1}
            showValue
            valueSuffix=" W"
            onChange={(w) => void setTdp(w)}
          />
        </PanelSectionRow>
      ) : (
        <PanelSectionRow><Field label="TDP" focusable={false}>Unknown</Field></PanelSectionRow>
      )}
      <PanelSectionRow><Field label="GPU clock" focusable={false}>{gpu}</Field></PanelSectionRow>
      {held && (
        <PanelSectionRow><ButtonItem layout="below" onClick={letGo}>Let Steam control the TDP</ButtonItem></PanelSectionRow>
      )}
      {perApp ? (
        <>
          <PanelSectionRow><Field label="Steam frame limit" focusable={false}>{perApp.fpsLimitEnabled ? `${perApp.fpsLimit ?? '?'} fps` : perApp.refreshHz ? `${perApp.refreshHz} fps (the screen's rate)` : 'Off'}</Field></PanelSectionRow>
          <PanelSectionRow><Field label="Steam refresh rate" focusable={false}>{perApp.refreshHz ? `${perApp.refreshHz} Hz` : 'Default'}</Field></PanelSectionRow>
          <PanelSectionRow><Field label="Per-game profile" focusable={false}>{perApp.perGameProfile ? 'On' : 'Off'}{ours ? '' : ' (another game)'}</Field></PanelSectionRow>
        </>
      ) : (
        <Note>Steam hasn't reported its Performance settings to DeckTune; check them in the Performance tab.</Note>
      )}
    </PanelSection>
  );
}

// With no game running: what DeckTune is still holding, and the games it has set, to undo.
function SavedGames({ settings }: { settings: Settings }) {
  const [power, setPowerState] = useState<PowerReadout | null>(null);
  useEffect(() => {
    const read = () => void getPower().then(setPowerState, () => {});
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, []);
  const ids = [...new Set([...Object.keys(settings.applied), ...Object.keys(settings.power)])].map(Number);
  const release = async () => {
    await clearPower();
    setPowerState(await getPower());
  };
  if (!ids.length && !power?.target) return null;
  return (
    <PanelSection title="Games DeckTune set">
      {power?.target && (
        <PanelSectionRow>
          <ButtonItem
            label={`Holding ${power.target.tdp ? `${power.target.tdp} W` : 'a fixed GPU clock'}`}
            description="No game is running, so nothing should be held."
            onClick={release}
          >
            Let go
          </ButtonItem>
        </PanelSectionRow>
      )}
      {ids.map((id) => {
        const kind = settings.applied[id];
        const tdp = settings.power[id]?.tdp;
        return (
          <PanelSectionRow key={id}>
            <ButtonItem
              label={gameName(id)}
              description={[kind ? KIND_LABEL[kind] : 'Custom', tdp ? `${tdp} W` : null].filter(Boolean).join(' · ')}
              onClick={() => showModal(
                <ConfirmModal
                  strTitle={`Reset ${gameName(id)}?`}
                  strDescription="DeckTune forgets this game's preset and TDP, and Steam's Performance settings for it go back to its defaults."
                  strOKButtonText="Reset"
                  onOK={() => forgetGame(id, gameName(id))}
                />,
              )}
            >
              Reset
            </ButtonItem>
          </PanelSectionRow>
        );
      })}
    </PanelSection>
  );
}

function AutoApply({ settings }: { settings: Settings }) {
  return (
    <PanelSection title="New games">
      <PanelSectionRow>
        <ToggleField
          label="Apply a preset automatically"
          description="When a game DeckTune hasn't set yet starts, apply its preset. Games you set yourself in Steam get overwritten once."
          checked={settings.auto}
          onChange={(on) => void updateSettings((s) => ({ ...s, auto: on }))}
        />
      </PanelSectionRow>
      {settings.auto && (
        <PanelSectionRow>
          <DropdownItem
            label="Preset"
            rgOptions={PROFILE_KINDS.map((k) => ({ data: k, label: KIND_LABEL[k] }))}
            selectedOption={settings.autoKind}
            onChange={(o) => void updateSettings((s) => ({ ...s, autoKind: o.data as ProfileKind }))}
          />
        </PanelSectionRow>
      )}
    </PanelSection>
  );
}

// Runs in the background whatever the menu shows: applies the chosen preset when a game starts
// that DeckTune hasn't set before.
async function autoApply(appId: number) {
  const s = await loadSettings();
  if (!s.auto || s.applied[appId]) return;
  const { model } = await loadDevice();
  if (!model) return;
  const data = await loadGame(appId).catch(() => null);
  const found = data ? presetsFor(data, model) : null;
  if (!found) return;
  // Give Steam a moment to load the game's profile before changing it.
  await new Promise((r) => setTimeout(r, 3000));
  const name = Router.MainRunningApp?.display_name ?? data!.name;
  try {
    report(s.autoKind, name, await apply({ appId, name }, model, found.stored.profiles[s.autoKind], s.autoKind), true);
  } catch (e) {
    log(`Auto-apply failed: ${e}`);
  }
}

function Icon() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </svg>
  );
}

export default definePlugin(() => {
  watchSteamState();
  const lifetime = SteamClient.GameSessions.RegisterForAppLifetimeNotifications((n) => {
    if (n.bRunning) {
      void holdPowerFor(n.unAppID).then(() => autoApply(n.unAppID));
    } else {
      // Steam updates its running app a moment after the notification.
      setTimeout(() => {
        const running = Router.MainRunningApp;
        const id = running ? Number(running.appid) : null;
        void holdPowerFor(id === n.unAppID ? null : id);
      }, 1500);
    }
  });
  // The player changed the TDP themselves (Steam's slider, another plugin): DeckTune has let go,
  // and stops holding a TDP for this game until a preset is applied again.
  const released = async (watts: number | null) => {
    const game = runningGame();
    if (game) {
      await updateSettings((s) => {
        const { [game.appId]: _, ...rest } = s.power;
        return { ...s, power: rest };
      });
    }
    toaster.toast({
      title: 'DeckTune let go of the TDP',
      body: `You set ${watts ? `${watts} W` : 'a different TDP'}${game ? ` for ${game.name}` : ''}. Apply a preset again to have DeckTune hold it.`,
    });
  };
  addEventListener('power_released', released);
  const running = Router.MainRunningApp;
  void holdPowerFor(running ? Number(running.appid) : null);

  return {
    name: 'DeckTune',
    titleView: <div className={staticClasses.Title}>DeckTune</div>,
    content: <Content />,
    icon: <Icon />,
    onDismount() {
      lifetime.unregister();
      removeEventListener('power_released', released);
      stopWatchingSteamState();
    },
  };
});
