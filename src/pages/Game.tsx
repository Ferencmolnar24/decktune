import { useEffect, useState, type ReactNode } from 'react';
import { catalogById, formatDate, loadFacts, loadProfileIndex, loadProfiles, type CatalogGame, type GameFacts } from '../lib/data';
import { loadPresetFeedback, tallyKey, votePreset, useReports, type PresetFeedback } from '../lib/reports';
import { getHandheld, isAlly, type DeckModel, type DeviceId } from '../lib/handhelds';
import { PROFILE_KINDS, viewForDevice, type GameProfiles, type ProfileKind, type ProfileView, type ProfileViewSet } from '../lib/profiles';
import { batteryFor, batteryRange } from '../lib/battery';
import { useLoad, useStored } from '../lib/state';
import { useBatteryHealth, useLibrary, useModel } from '../lib/library';
import { useDevice } from '../App';
import {
  BackLink, CopyButton, DeckVerifiedLine, EmptyState, ErrorRow, GameArt, Icon, PRESET_LOOK, Stat, TierBadge, capitalize, reviewTone,
} from '../components/ui';
import { GameReports, HowPostingWorks, ShareButton } from '../components/Reports';
import { CompareHandhelds } from '../components/Compare';

// The visitor's handheld, model and battery health: what every battery estimate is worked out for.
type Own = { device: DeviceId; model: DeckModel; health: number };

interface GameInfo { appId: number; name: string; image?: string; hasProfiles: boolean }

async function loadGame(appId: number): Promise<GameInfo | null> {
  const index = await loadProfileIndex();
  const row = index.find((r) => r[0] === appId);
  // Games with presets carry their name and art in the small index; only others need the catalog.
  if (row) return { appId, name: row[1], image: row[3], hasProfiles: true };
  const catalog = await catalogById().catch(() => null);
  const meta = catalog?.get(appId);
  const name = meta?.name ?? row?.[1];
  return name ? { appId, name, image: meta?.image, hasProfiles: !!row } : null;
}

export function GamePage({ appId }: { appId: number }) {
  const [device, setDevice] = useDevice();
  const [game, failed, retry] = useLoad(() => loadGame(appId), [appId]);
  const [facts] = useLoad(loadFacts, []);
  const [byId] = useLoad(catalogById, []);
  const [reports] = useReports();
  const [profiles, profilesFailed, retryProfiles] = useLoad(
    () => (game?.hasProfiles ? loadProfiles(appId) : Promise.resolve(null)), [appId, game?.hasProfiles]);
  const [health] = useBatteryHealth();
  const [model] = useModel(device);
  const { has, toggle } = useLibrary();

  useEffect(() => {
    if (game) document.title = `${game.name} · DeckTune`;
    return () => {
      document.title = 'DeckTune: Steam Deck & ROG Ally settings for every game';
    };
  }, [game]);

  if (failed) return <div className="container-page pt-6 pb-16 flex flex-col gap-4"><BackLink /><ErrorRow text="Couldn't load this game." onRetry={retry} /></div>;
  if (game === undefined) {
    return (
      <div className="container-page pt-6 pb-16 flex flex-col gap-6">
        <BackLink />
        <div className="skeleton h-56 rounded-lg" />
        <div className="skeleton h-40 rounded-lg" />
      </div>
    );
  }
  if (game === null) {
    return (
      <div className="container-page pt-6 pb-16 flex flex-col gap-6">
        <BackLink />
        <EmptyState icon="search-x" title="DeckTune doesn't know this game" body="It may be a DLC, a soundtrack or not released yet. Search for the game from the home page." />
      </div>
    );
  }

  const f = facts?.get(appId);
  const meta = byId?.get(appId);
  const saved = has(appId);
  const gameReports = (reports ?? []).filter((r) => r.appId === appId);
  const own: Own = { device, model, health };
  const ownSet = profiles ? viewForDevice(profiles, device, f?.deck ?? 0) : null;
  const batteryEstimate = ownSet ? batteryRange(batteryFor(device, own).wh, ownSet.Optimal.drawWatts) : undefined;
  const reportGame = { appId: game.appId, name: game.name, hasPresets: game.hasProfiles };

  return (
    <div className="flex flex-col fade-in">
      <section className="relative overflow-hidden bg-panel border-b border-border">
        <div className="absolute inset-0 opacity-20 blur-md scale-110" aria-hidden="true">
          <GameArt appId={appId} name={game.name} image={game.image} className="w-full h-full" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-r from-panel via-panel/90 to-panel/60" aria-hidden="true" />
        <div className="relative container-page pt-5 pb-8 flex flex-col gap-5">
          <BackLink current={game.name} />
          <div className="flex flex-wrap gap-8 items-center">
            <GameArt appId={appId} name={game.name} image={game.image ?? meta?.image}
              className="flex-[0_1_420px] min-w-[min(100%,260px)] aspect-[460/215] rounded-lg border border-border-strong shadow-[0_24px_50px_-24px_rgba(0,0,0,0.9)]" />
            <div className="flex-[1_1_440px] min-w-0 flex flex-col gap-3.5">
              <div>
                <h1 className="font-heading text-4xl sm:text-5xl font-bold leading-[1.02] text-[#f2f6fa]">{game.name}</h1>
                <p className="eyebrow text-faint mt-2">App {appId}{meta ? ` · Released ${formatDate(meta.released)}` : ''}</p>
              </div>
              <Facts facts={f} loaded={!!facts} meta={meta} />
              <div className="flex gap-2 flex-wrap pt-1">
                <button type="button" className={saved ? 'btn-outline' : 'btn-primary'} onClick={() => toggle(game)}>
                  <Icon name={saved ? 'bookmark-check' : 'bookmark-plus'} />
                  {saved ? 'In your library' : 'Add to library'}
                </button>
                <a className="btn-outline" href="#reports" onClick={(e) => { e.preventDefault(); document.getElementById('reports')?.scrollIntoView({ behavior: 'smooth' }); }}>
                  <Icon name="users" /> Player reports ({gameReports.length})
                </a>
                <a className="btn-ghost" href={`https://www.protondb.com/app/${appId}`} target="_blank" rel="noreferrer">ProtonDB <Icon name="external-link" className="w-3.5 h-3.5" /></a>
                <a className="btn-ghost" href={`https://store.steampowered.com/app/${appId}`} target="_blank" rel="noreferrer">Steam store <Icon name="external-link" className="w-3.5 h-3.5" /></a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="container-page pt-9 pb-16 flex flex-wrap gap-8 items-start">
        <div className="flex-[999_1_640px] min-w-0 flex flex-col gap-10">
          {!game.hasProfiles ? <NoPresets game={game} device={device} />
            : profilesFailed ? <ErrorRow text="Couldn't load this game's presets." onRetry={retryProfiles} />
              : !profiles ? <div className="skeleton h-96 rounded-lg" />
                : <Presets profiles={profiles} game={reportGame} device={device} facts={f} own={own} onSwitch={setDevice} />}

          {(profiles || gameReports.length > 0) && (
            <CompareHandhelds key={device} profiles={profiles ?? null} verified={f?.deck ?? 0} reports={gameReports} device={device} own={own} />
          )}

          <GameReports game={reportGame} reports={gameReports} device={device} batteryEstimate={batteryEstimate} />
        </div>

        <aside className="flex-[1_1_300px] min-w-[min(100%,280px)] flex flex-col gap-4">
          <GameInfo appId={appId} facts={f} meta={meta} generated={ownSet?.generated} />
          {getHandheld(device).family === 'deck' && game.hasProfiles && (
            <div className="card p-[18px]">
              <p className="eyebrow text-brand-text mb-2">Decky Loader plugin</p>
              <p className="text-sm text-[#a9b6c6] mb-2">On the Deck itself, the DeckTune plugin applies these presets from the Quick Access Menu in one tap.</p>
              <a href="#/guide" className="text-sm font-semibold text-brand-text hover:text-[#b3d8ff] inline-flex items-center min-h-9">Get the plugin →</a>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

// The game's facts as a SteamDB-style key/value table.
function GameInfo({ appId, facts, meta, generated }: { appId: number; facts?: GameFacts; meta?: CatalogGame; generated?: string }) {
  const deck = facts?.deck === 3 ? ['Verified', 'text-[#6fd35a]'] : facts?.deck === 2 ? ['Playable', 'text-[#e8b72c]'] : facts?.deck === 1 ? ['Unsupported', 'text-[#ff8f8f]'] : ['Not rated', 'text-faint'];
  const rows: [string, ReactNode][] = [
    ['App ID', <span className="num text-[13px]">{appId}</span>],
    ...(meta ? [
      ['Released', <span className="num text-[13px]">{formatDate(meta.released)}</span>] as [string, ReactNode],
      ['Steam reviews', meta.reviews === 0 ? <span className="text-faint">None yet</span>
        : <span className="num text-[13px]"><span style={{ color: reviewTone(meta.positivePct) }}>{meta.positivePct}%</span> · {meta.reviews.toLocaleString('en-US')}</span>] as [string, ReactNode],
    ] : []),
    ['ProtonDB tier', facts?.tier ? <TierBadge tier={facts.tier} /> : <span className="text-faint">Not rated</span>],
    ...(facts?.tier ? [
      ['Trending', <TierBadge tier={facts.trending} />] as [string, ReactNode],
      ['ProtonDB reports', <span className="num text-[13px]">{facts.reports.toLocaleString('en-US')} · {facts.confidence}</span>] as [string, ReactNode],
    ] : []),
    ['Steam Deck', <span className={`text-[13px] font-semibold ${deck[1]}`}>{deck[0]}</span>],
    ...(generated ? [['Presets built', <span className="num text-[13px]">{generated}</span>] as [string, ReactNode]] : []),
  ];
  return (
    <div className="rounded-lg border border-border bg-[#0f161f] overflow-hidden">
      <p className="px-3.5 py-2.5 bg-panel border-b border-border eyebrow text-faint">Game info</p>
      <dl className="text-sm">
        {rows.map(([k, v], i) => (
          <div key={k} className={`flex justify-between items-center gap-3 px-3.5 py-2.5 ${i < rows.length - 1 ? 'border-b border-[#1a2533]' : ''}`}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Facts({ facts, loaded, meta }: { facts?: GameFacts; loaded: boolean; meta?: CatalogGame }) {
  if (!loaded) return <div className="flex gap-2"><div className="skeleton h-8 w-40 rounded-md" /><div className="skeleton h-8 w-44 rounded-md" /></div>;
  const chip = 'inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-[#263449] bg-card/80 text-[13px]';
  return (
    <div className="flex gap-2 flex-wrap items-center">
      <span className={chip}>
        <TierBadge tier={facts?.tier || 'unrated'} />
        <span className="text-[#a9b6c6]">
          {facts?.tier ? `ProtonDB${facts.trending && facts.trending !== facts.tier ? ` · trending ${capitalize(facts.trending)}` : ''}` : facts ? 'No ProtonDB reports yet' : 'ProtonDB not tracked yet'}
        </span>
      </span>
      <span className={chip}><DeckVerifiedLine facts={facts} /></span>
      {meta && meta.reviews > 0 && (
        <span className={`${chip} text-[#a9b6c6]`}>
          <span className="num font-semibold" style={{ color: reviewTone(meta.positivePct) }}>{meta.positivePct}%</span>
          of {meta.reviews.toLocaleString('en-US')} Steam reviews
        </span>
      )}
    </div>
  );
}

function NoPresets({ game, device }: { game: GameInfo; device: DeviceId }) {
  return (
    <div className="flex flex-col items-center gap-4 card p-8 sm:p-12 text-center">
      <Icon name="sliders-horizontal" className="w-7 h-7 text-brand-text" />
      <h2 className="font-heading text-2xl font-bold">No DeckTune presets for this game yet</h2>
      <p className="text-muted-foreground max-w-lg">
        Player reports below are the best guide for now. If you've played it, share the settings that worked on your {getHandheld(device).name}, and see <a className="text-brand-text hover:underline" href="#/guide">Tune it yourself</a> for a method that works for any game.
      </p>
      <ShareButton game={{ appId: game.appId, name: game.name, hasPresets: game.hasProfiles }} device={device} />
      <HowPostingWorks />
    </div>
  );
}

const LOOK = PRESET_LOOK;

function Presets({ profiles, game, device, facts, own, onSwitch }: {
  profiles: GameProfiles; game: { appId: number; name: string; hasPresets: boolean }; device: DeviceId; facts?: GameFacts; own: Own;
  onSwitch: (d: DeviceId) => void;
}) {
  const [tab, setTab] = useState<ProfileKind>('Optimal');
  const [feedback, setFeedback] = useState<PresetFeedback | null>(null);
  const [loadedFeedback] = useLoad(() => loadPresetFeedback(game.appId).catch(() => null), [game.appId]);
  const tallies = feedback ?? loadedFeedback ?? null;
  const name = getHandheld(device).name;
  const { model, wh, health } = batteryFor(device, own);

  const set = viewForDevice(profiles, device, facts?.deck ?? 0);
  if (!set) {
    // A Deck model without its own profile: offer the one that exists.
    const other = (['oled', 'lcd'] as DeviceId[]).find((d) => profiles.devices[d]);
    return (
      <EmptyState icon="sliders-horizontal" title={`No ${name} presets for this game`} body="Presets were built for the other Steam Deck model.">
        {other && <button type="button" className="btn-outline mt-2" onClick={() => onSwitch(other)}>See {getHandheld(other).name} presets</button>}
      </EmptyState>
    );
  }

  const ally = isAlly(device);
  const profile = set[tab];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-1 max-w-3xl">
          <h2 className="font-heading text-[28px] font-bold leading-tight text-[#f2f6fa]">{name} presets</h2>
          <p className="text-muted-foreground">{set.summary}</p>
          <Basis set={set} />
        </div>
        {ally && <button type="button" className="btn-ghost" onClick={() => onSwitch(set.sourceDevice)}>See {getHandheld(set.sourceDevice).name} presets</button>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="tablist" aria-label="Preset">
        {PROFILE_KINDS.map((kind) => {
          const look = LOOK[kind];
          const active = tab === kind;
          const t = tallies?.get(tallyKey(device, kind));
          const votes = t ? t.up + t.down : 0;
          return (
            <button key={kind} type="button" role="tab" aria-selected={active} onClick={() => setTab(kind)}
              className={`relative overflow-hidden flex flex-col items-start gap-2.5 rounded-lg border p-4 pt-[18px] text-left cursor-pointer transition-colors duration-150 ${active ? look.active : 'border-border bg-card hover:border-[#3d5878]'}`}>
              <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: look.color }} />
              <span className="flex items-center gap-2 font-bold">
                <Icon name={look.icon} className={`w-4 h-4 ${look.text}`} />
                {look.title}
              </span>
              <span className="flex flex-wrap gap-x-5 gap-y-1">
                <span><span className="block eyebrow text-[10px] text-faint">Expected</span><span className="num text-base font-semibold text-[#f2f6fa]">{set[kind].expectedFps}</span></span>
                <span><span className="block eyebrow text-[10px] text-faint">Battery</span><span className="num text-base font-semibold text-[#f2f6fa]">{batteryRange(wh, set[kind].drawWatts)}</span></span>
              </span>
              {votes >= 3 && (
                <span className={`text-xs tabular-nums ${t!.up / votes >= 0.7 ? 'text-emerald-300' : t!.up / votes >= 0.4 ? 'text-amber-200' : 'text-rose-300'}`}>
                  {Math.round((t!.up / votes) * 100)}% of {votes} players say it works
                </span>
              )}
            </button>
          );
        })}
      </div>

      <Detail kind={tab} p={profile} />

      <PresetVote appId={game.appId} device={device} kind={tab} game={game} tallies={tallies} onTallies={setFeedback} />

      {set.knownIssues.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-[#e8b72c]/[0.04] border border-[#e8b72c]/30 px-[18px] py-4">
          <p className="flex items-center gap-2 font-bold text-[#f0cf6b]"><Icon name="triangle-alert" className="w-4 h-4" /> Known issues</p>
          <ul className="list-disc pl-5 flex flex-col gap-1 text-sm text-[#c9d3df]">
            {set.knownIssues.map((i) => <li key={i}>{i}</li>)}
          </ul>
        </div>
      )}

      <p className="caption">
        Battery times are estimates from each preset's power draw and your {model.name}'s {model.batteryWh} Wh battery{health < 100 ? ` at ${health}% health` : ''}.{' '}
        {ally
          ? `Converted from the ${getHandheld(set.sourceDevice).name} preset built ${set.generated}. Ally numbers are estimates: check them in-game, and see the player reports below for what people actually measured.`
          : `Built ${set.generated} from the Steam store listing, ProtonDB and Steam Deck Verified data${set.sources ? ` and ${set.sources} web guides` : ''}. Check them in-game; results can change with game updates, and the player reports below show what really works.`}
        {!ally && <> On the Deck itself, the <a href="#/guide" className="underline">DeckTune plugin</a> applies a preset in one tap.</>}
      </p>
    </section>
  );
}

// "Did this preset work for you?": one tap, changeable, and tapping your answer again takes it back.
// A "no" points to the report form, so the next player learns what to change.
function PresetVote({ appId, device, kind, game, tallies, onTallies }: {
  appId: number; device: DeviceId; kind: ProfileKind; game: { appId: number; name: string; hasPresets: boolean };
  tallies: PresetFeedback | null; onTallies: (t: PresetFeedback) => void;
}) {
  const [mine, setMine] = useStored<Record<string, 'up' | 'down'>>('preset-votes', {});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = `${appId}:${device}:${kind}`;
  const vote = mine[id];
  const t = tallies?.get(tallyKey(device, kind)) ?? { up: 0, down: 0 };

  async function cast(answer: 'up' | 'down') {
    const next = vote === answer ? null : answer;
    setBusy(true);
    setFailed(false);
    try {
      onTallies(await votePreset(appId, device, kind, next === null ? null : next === 'up'));
      setMine((m) => {
        const copy = { ...m };
        if (next) copy[id] = next;
        else delete copy[id];
        return copy;
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const btn = (answer: 'up' | 'down') => {
    const on = vote === answer;
    const up = answer === 'up';
    return (
      <button type="button" disabled={busy} aria-pressed={on} onClick={() => cast(answer)}
        className={`inline-flex items-center gap-2 min-h-10 px-3.5 rounded-md border text-sm font-semibold num cursor-pointer transition-colors duration-150 disabled:opacity-60 ${
          on ? (up ? 'border-[#4ade80] bg-[#4ade80]/12 text-[#f2f6fa]' : 'border-[#ff7b7b] bg-[#ff7b7b]/12 text-[#f2f6fa]') : 'border-border-strong text-[#a9b6c6] hover:text-foreground hover:bg-muted'}`}>
        <Icon name={up ? 'thumbs-up' : 'thumbs-down'} className="w-4 h-4" />
        {up ? 'Worked' : 'Didn’t'} · {up ? t.up : t.down}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-[#0f161f] px-[18px] py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 min-w-[14rem] font-semibold">Did the {LOOK[kind].title} preset work on your {getHandheld(device).shortName}?</p>
        <div className="flex gap-2">{btn('up')}{btn('down')}</div>
      </div>
      {failed && <p className="text-xs text-rose-300">Couldn\u’t save your answer. Try again.</p>}
      {vote === 'down' && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-3 fade-in">
          <p className="flex-1 min-w-[14rem] caption">Thanks. What was off? A short report with what you changed helps the next player, and shows DeckTune what to fix.</p>
          <ShareButton game={game} device={device} className="btn-outline" label="Share what worked" />
        </div>
      )}
      {vote === 'up' && <p className="caption fade-in">Thanks! Tap it again to take your answer back.</p>}
    </div>
  );
}

function Basis({ set }: { set: ProfileViewSet }) {
  const look = {
    converted: ['arrow-right-left', 'Converted from Steam Deck settings', 'border-violet-400/40 bg-violet-400/10 text-violet-300'],
    reports: ['users', 'From Deck player reports', 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'],
    guides: ['book-open', 'From PC guides and benchmarks', 'border-sky-400/40 bg-sky-400/10 text-sky-300'],
    estimate: ['calculator', "Estimated from the game's requirements", 'border-amber-400/40 bg-amber-400/10 text-amber-200'],
  }[set.basis];
  if (!look) return null;
  const [icon, label, tone] = look;
  return (
    <div className="flex items-start gap-2 flex-wrap pt-1">
      <span className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 max-w-full text-xs font-semibold ${tone}`}>
        <Icon name={icon} className="w-3.5 h-3.5" />
        {set.confidence ? `${label} · ${set.confidence} confidence` : label}
      </span>
      {set.basisNote && <span className="caption flex-1 min-w-[12rem] pt-1">{set.basisNote}</span>}
    </div>
  );
}

function Detail({ kind, p }: { kind: ProfileKind; p: ProfileView }) {
  const look = LOOK[kind];
  const settings = p.inGameSettings.filter((s, i, all) => s.Name.toLowerCase() !== 'resolution' && all.findIndex((x) => x.Name === s.Name) === i);
  const quiet = (v: string) => /^(off|none|disabled)$/i.test(v.trim());
  return (
    <div key={kind} className="rounded-lg bg-card border border-border overflow-hidden fade-in">
      <div className="flex items-center gap-2.5 px-[18px] py-3 bg-panel border-b border-border">
        <span className="w-2 h-2 rounded-[2px]" style={{ background: look.color }} />
        <span className="font-bold">{look.title}</span>
      </div>
      <div className="flex flex-wrap">
        <div className="flex-[1_1_320px] min-w-0 px-[18px] py-4 md:border-r border-[#1a2533]">
          <p className="eyebrow text-faint mb-1">{p.systemTitle}</p>
          {p.system.map((s) => <Stat key={s.label} label={s.label} value={s.value} />)}
        </div>
        <div className="flex-[1_1_320px] min-w-0 px-[18px] py-4">
          <p className="eyebrow text-faint mb-1">In-game graphics</p>
          <Stat label="Resolution" value={p.resolution} />
          {settings.map((s) => (
            <div key={s.Name} className="flex items-baseline justify-between gap-4 py-2 border-b border-border/70">
              <span className="text-sm text-[#c9d3df]">{s.Name}</span>
              <span className={`num text-sm text-right ${quiet(s.Value) ? 'text-faint' : 'text-[#f2f6fa]'}`}>{s.Value}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 border-t border-border">
        <div className="flex flex-col gap-1.5 px-[18px] py-3.5 min-w-0 md:border-r border-[#1a2533]">
          <p className="eyebrow text-faint">Launch options</p>
          {p.launchOptions.trim() ? (
            <div className="flex items-center gap-2 min-w-0">
              <code className="font-mono text-sm break-all flex-1 min-w-0">{p.launchOptions}</code>
              <CopyButton text={p.launchOptions} label="Copy launch options" />
            </div>
          ) : <p className="text-sm text-muted-foreground">None needed</p>}
        </div>
        <div className="flex flex-col gap-1.5 px-[18px] py-3.5 border-t md:border-t-0 border-[#1a2533]">
          <p className="eyebrow text-faint">{p.compatTitle}</p>
          <p className="text-sm">{p.compat}</p>
        </div>
      </div>
      <div className="px-[18px] py-3.5 border-t border-border">
        <p className="eyebrow text-faint mb-1">Why these settings</p>
        <p className="text-sm text-[#c9d3df] max-w-[820px]">{p.notes}</p>
      </div>
    </div>
  );
}
