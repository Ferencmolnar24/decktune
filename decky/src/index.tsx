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
  staticClasses,
  ToggleField,
} from '@decky/ui';
import { definePlugin, toaster } from '@decky/api';
import { useEffect, useState, type ReactNode } from 'react';
import { PROFILE_KINDS, type DeckProfile, type GameProfiles, type ProfileKind } from './shared/profiles';
import {
  batteryText, DECK_NAME, deltaFor, expectedFps, KIND_LABEL, launchOptionsFor, planFor, planSummary, presetsFor, SITE, type DeckId,
} from './plan';
import { applyToSteam, perfAvailable, resetSteam } from './perf';
import { loadDevice, loadGame, loadSettings, updateSettings, useDevice, useSettings, type Settings } from './store';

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

async function apply(game: RunningGame, device: DeckId, profile: DeckProfile, kind: ProfileKind) {
  await applyToSteam(game.appId, deltaFor(planFor(profile, device)));
  await updateSettings((s) => ({ ...s, applied: { ...s.applied, [game.appId]: kind } }));
}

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
  if (!perfAvailable()) {
    return <PanelSection><Note>This version of Steam doesn't let plugins change performance settings. Update SteamOS and try again.</Note></PanelSection>;
  }

  return (
    <>
      {game
        ? <GamePresets key={game.appId} game={game} device={device.model} settings={settings} />
        : (
          <PanelSection title="No game running">
            <Note>Start a game, then open DeckTune here to apply its preset. Steam keeps it for that game.</Note>
          </PanelSection>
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
      await apply(game, device, set[kind], kind);
      setViewing(kind);
      toaster.toast({ title: `${KIND_LABEL[kind]} applied`, body: `${game.name}: ${planSummary(planFor(set[kind], device))}` });
    } catch {
      toaster.toast({ title: 'DeckTune', body: "Couldn't change Steam's performance settings. Try again, or set them by hand." });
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
        <Note>Applying sets Steam's own per-game Performance settings, so they stay with this game. Battery times are estimates.</Note>
      </PanelSection>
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
      onOK={async () => {
        try {
          await resetSteam(game.appId);
          await updateSettings((s) => {
            const { [game.appId]: _, ...rest } = s.applied;
            return { ...s, applied: rest };
          });
          toaster.toast({ title: 'Back to Steam defaults', body: game.name });
        } catch {
          toaster.toast({ title: 'DeckTune', body: "Couldn't reset Steam's performance settings." });
        }
      }}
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

      <PanelSectionRow><Field label="Steam sets" focusable={false} bottomSeparator="none" /></PanelSectionRow>
      <PanelSectionRow><Field label="Refresh rate" focusable={false}>{plan.refreshHz} Hz</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Frame limit" focusable={false}>{plan.fpsLimit > 0 ? `${plan.fpsLimit} fps` : 'Off'}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="TDP limit" focusable={false}>{plan.tdpWatts > 0 ? `${plan.tdpWatts} W` : 'Off'}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Scaling" focusable={false}>{plan.scalingLabel}</Field></PanelSectionRow>
      <PanelSectionRow><Field label="Half-rate shading" focusable={false}>{plan.halfRateShading ? 'On' : 'Off'}</Field></PanelSectionRow>
      {plan.adjusted && <Note>{plan.adjusted}</Note>}

      <PanelSectionRow><Field label="Set these yourself" focusable={false} bottomSeparator="none" /></PanelSectionRow>
      {profile.GpuClockMhz > 0 && (
        <PanelSectionRow><Field label="GPU clock" focusable={false} description="Optional: Performance › Advanced view">{profile.GpuClockMhz} MHz</Field></PanelSectionRow>
      )}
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
  if (!s.auto || s.applied[appId] || !perfAvailable()) return;
  const { model } = await loadDevice();
  if (!model) return;
  const data = await loadGame(appId).catch(() => null);
  const found = data ? presetsFor(data, model) : null;
  if (!found) return;
  // Give Steam a moment to load the game's profile before changing it.
  await new Promise((r) => setTimeout(r, 3000));
  const name = Router.MainRunningApp?.display_name ?? data!.name;
  try {
    await apply({ appId, name }, model, found.stored.profiles[s.autoKind], s.autoKind);
    toaster.toast({ title: `DeckTune: ${KIND_LABEL[s.autoKind]} applied`, body: `${name}. Change it in DeckTune's menu.` });
  } catch {
    // Nothing to undo; the menu still offers the presets.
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
  const lifetime = SteamClient.GameSessions.RegisterForAppLifetimeNotifications((n) => {
    if (n.bRunning) void autoApply(n.unAppID);
  });

  return {
    name: 'DeckTune',
    titleView: <div className={staticClasses.Title}>DeckTune</div>,
    content: <Content />,
    icon: <Icon />,
    onDismount() {
      lifetime.unregister();
    },
  };
});
