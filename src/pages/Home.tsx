import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  catalogById, compact, formatDate, loadCatalog, loadFacts, loadProfileIndex, loadProfiles, POPULAR, ratingOf,
  type CatalogGame, type GameFacts, type GameRef,
} from '../lib/data';
import { getHandheld, type DeviceId } from '../lib/handhelds';
import { hasSettingsFor, PROFILE_KINDS, viewForDevice, type ProfileKind, type ProfileView } from '../lib/profiles';
import { batteryFor, batteryRange } from '../lib/battery';
import { useLoad, useStored } from '../lib/state';
import { useReports } from '../lib/reports';
import { useBatteryHealth, useLibrary, useModel } from '../lib/library';
import { useDevice } from '../App';
import {
  DeckStatus, EmptyState, ErrorRow, GameArt, Icon, PRESET_LOOK, PresetPips, SectionHeader, TierBadge,
  capitalize, normalizeTier, reviewTone,
} from '../components/ui';
import { ReportCard } from '../components/Reports';

const PAGE = 24;
const TIER_ORDER = ['platinum', 'gold', 'silver', 'bronze', 'borked', 'pending', 'unrated'];

// Case, spaces and punctuation don't matter: "baldurs gate" finds "Baldur's Gate 3".
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

export function Home() {
  const [device] = useDevice();
  const [index] = useLoad(loadProfileIndex, []);
  const [facts] = useLoad(loadFacts, []);
  const [byId] = useLoad(catalogById, []);
  const [reports] = useReports();
  const [query, setQuery] = useState('');
  const searching = query.trim().length > 0;

  const settings = useMemo(() => new Map((index ?? []).map((r) => [r[0], r[2]])), [index]);
  const images = useMemo(() => new Map((index ?? []).map((r) => [r[0], r[3]])), [index]);
  const reportCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of reports ?? []) m.set(r.appId, (m.get(r.appId) ?? 0) + 1);
    return m;
  }, [reports]);
  const ready = useCallback((appId: number) => hasSettingsFor(settings.get(appId) ?? [], device), [settings, device]);
  const featured = index ? POPULAR.find((g) => ready(g.appId)) : undefined;

  return (
    <>
      <section className="grid-backdrop border-b border-border">
        <div className="container-page py-12 sm:py-16 flex flex-wrap gap-x-14 gap-y-10 items-center">
          <div className="flex-[1_1_520px] min-w-0 flex flex-col fade-in">
            <p className="eyebrow text-muted-foreground flex items-center gap-2.5 mb-5">
              <span className="w-2 h-2 rounded-[2px] bg-brand" />Steam Deck · ROG Ally · Proton
            </p>
            <h1 className="font-heading font-bold text-[40px] sm:text-[60px] leading-[1.02] tracking-[-0.01em] text-[#f2f6fa] max-w-[660px]">
              Every Steam game, tuned for your handheld.
            </h1>
            <p className="mt-5 mb-7 text-lg leading-relaxed text-[#a9b6c6] max-w-[560px]">
              Max Battery, Optimal and Max Performance presets for the Steam Deck and every ROG Ally, plus reports from players on how games really run. Free, no account needed to read.
            </p>
            <form role="search" onSubmit={(e) => e.preventDefault()}
              className="flex items-center gap-2 rounded-lg bg-card border border-border-strong p-1.5 pl-4 max-w-[640px] focus-within:border-brand transition-colors">
              <Icon name="search" className="w-5 h-5 text-faint shrink-0" />
              <input
                type="search"
                className="flex-1 min-w-0 bg-transparent border-0 h-11 text-base font-medium outline-none placeholder:text-faint"
                placeholder="Search Steam games, e.g. Elden Ring, Hades, Balatro"
                aria-label="Search Steam games"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {searching && (
                <button type="button" className="btn-ghost btn-icon" aria-label="Clear search" onClick={() => setQuery('')}>
                  <Icon name="x" />
                </button>
              )}
            </form>
            <p className="mt-3.5 text-sm text-faint flex flex-wrap gap-x-4 gap-y-1">
              <span>Popular:</span>
              {POPULAR.slice(0, 5).map((g) => <a key={g.appId} href={`#/game/${g.appId}`} className="text-brand-text hover:text-[#b3d8ff]">{g.name}</a>)}
            </p>
          </div>
          <div className="flex-[0_1_440px] min-w-[min(100%,300px)]">
            {featured ? <PresetPanel game={{ ...featured, image: images.get(featured.appId) }} facts={facts?.get(featured.appId)} device={device} />
              : <div className="skeleton h-[470px] rounded-lg" />}
          </div>
        </div>
      </section>

      <div className="container-page pt-12 pb-16 flex flex-col gap-12">
        {searching ? (
          <Browse query={query} ready={ready} settings={settings} reportCounts={reportCounts} device={device} facts={facts} />
        ) : (
          <>
            <section className="flex flex-col gap-4">
              <SectionHeader title="Popular on handhelds" subtitle="The most reported games on ProtonDB" />
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {POPULAR.slice(0, 12).map((g) => (
                  <GameTile key={g.appId} game={{ ...g, image: images.get(g.appId) }} meta={byId?.get(g.appId)} facts={facts?.get(g.appId)}
                    ready={ready(g.appId)} reports={reportCounts.get(g.appId)} />
                ))}
              </div>
            </section>

            {reports && reports.length > 0 && (
              <section className="flex flex-col gap-4">
                <SectionHeader title="Latest player reports" subtitle="How games run on real handhelds"
                  action={<a href="#/community" className="btn-ghost text-brand-text">See all reports</a>} />
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {reports.slice(0, 4).map((r) => <ReportCard key={r.id} report={r} showGame />)}
                </div>
              </section>
            )}

            <div className="flex flex-wrap gap-8 items-start">
              <div className="flex-[999_1_640px] min-w-0">
                <Browse query="" ready={ready} settings={settings} reportCounts={reportCounts} device={device} facts={facts} />
              </div>
              <aside className="flex-[1_1_300px] min-w-[min(100%,280px)] flex flex-col gap-4">
                <Library ready={ready} facts={facts} />
                <div className="card p-[18px]">
                  <p className="eyebrow text-brand-text mb-2">Decky Loader plugin</p>
                  <h3 className="font-heading text-[19px] font-bold mb-1.5">Apply presets on the Deck</h3>
                  <p className="text-sm text-[#a9b6c6] mb-3.5">The DeckTune plugin puts every preset in the Quick Access Menu. Pick one and it sets the TDP, GPU clock and frame limit for you.</p>
                  <a href="#/guide" className="btn-outline">Get the plugin <Icon name="arrow-right" /></a>
                </div>
                <div className="card p-[18px]">
                  <h3 className="font-heading text-[19px] font-bold mb-1.5">No preset for your game?</h3>
                  <p className="text-sm text-[#a9b6c6] mb-2">Tune it yourself: a step-by-step method that works for any game, from frame limit to TDP.</p>
                  <a href="#/guide" className="text-sm font-semibold text-brand-text hover:text-[#b3d8ff] inline-flex items-center min-h-9">Open the guide →</a>
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </>
  );
}

// ───────────────────────── Hero preset panel ─────────────────────────

// How far along its range a Deck setting sits, for the slider-like bars: none for text settings.
function barPct(label: string, value: string, device: DeviceId): number | null {
  const n = parseFloat(value);
  const maxHz = device === 'oled' ? 90 : device === 'lcd' ? 60 : 120;
  const max = /refresh|frame/i.test(label) ? maxHz : /tdp/i.test(label) ? 15 : /gpu clock/i.test(label) ? 1600 : 0;
  if (!max) return null;
  if (Number.isNaN(n)) return /no limit|off|auto/i.test(value) ? 100 : null;
  return Math.min(100, Math.round((n / max) * 100));
}

// A real preset, laid out like the Deck's Quick Access › Performance menu: the first thing a visitor
// sees is what DeckTune actually gives them.
function PresetPanel({ game, facts, device }: { game: GameRef; facts?: GameFacts; device: DeviceId }) {
  const [profiles, failed, retry] = useLoad(() => loadProfiles(game.appId), [game.appId]);
  const [kind, setKind] = useState<ProfileKind>('Optimal');
  const [health] = useBatteryHealth();
  const [model] = useModel(device);
  const handheld = getHandheld(device);

  if (failed) return <ErrorRow text="Couldn't load this preset." onRetry={retry} />;
  if (!profiles) return <div className="skeleton h-[470px] rounded-lg" />;
  const set = viewForDevice(profiles, device, facts?.deck ?? 0);
  if (!set) return null;
  const { wh } = batteryFor(device, { device, model, health });
  const p: ProfileView = set[kind];
  const look = PRESET_LOOK[kind];
  const rows = [...p.system.slice(0, 4), { label: 'Resolution', value: p.resolution }];

  return (
    <div className="rounded-[10px] bg-card border border-[#263449] overflow-hidden shadow-[0_30px_70px_-30px_rgba(0,0,0,0.85)] fade-in">
      <div className="flex justify-between items-center gap-3 px-4 py-3 bg-panel border-b border-border">
        <span className="eyebrow text-muted-foreground">Performance preset</span>
        <span className="num text-[11px] uppercase text-[#c9d3df] border border-border-strong rounded-sm px-2 py-0.5">{handheld.shortName}</span>
      </div>
      <a href={`#/game/${game.appId}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-muted/50 transition-colors">
        <GameArt appId={game.appId} name={game.name} image={game.image} className="w-[72px] aspect-[460/215] rounded-sm shrink-0" />
        <span className="min-w-0">
          <span className="block font-bold text-[#f2f6fa] truncate">{game.name}</span>
          <span className="block text-xs text-faint">Built {set.generated}</span>
        </span>
      </a>
      <div className="grid grid-cols-3 gap-1.5 px-4 pb-3" role="tablist" aria-label="Preset">
        {PROFILE_KINDS.map((k) => {
          const l = PRESET_LOOK[k];
          const on = k === kind;
          return (
            <button key={k} type="button" role="tab" aria-selected={on} onClick={() => setKind(k)}
              className={`flex flex-col items-start gap-0.5 min-h-[52px] px-2.5 py-2 rounded-md border text-left cursor-pointer transition-colors ${on ? `${l.active} text-[#f2f6fa]` : 'border-[#243245] bg-panel text-[#a9b6c6] hover:border-border-strong'}`}>
              <span className="flex items-center gap-1.5 text-[13px] font-bold"><span className="w-1.5 h-1.5 rounded-full" style={{ background: l.color }} />{l.short}</span>
              <span className="num text-[11px] text-muted-foreground">{set[k].expectedFps}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-3 px-4 pt-1.5 pb-4">
        {rows.map((r) => {
          const pct = barPct(r.label, r.value, device);
          return (
            <div key={r.label}>
              <div className="flex justify-between gap-3 text-sm"><span className="text-[#c9d3df]">{r.label}</span><span className="num text-[#f2f6fa] text-right">{r.value}</span></div>
              {pct !== null && (
                <div className="h-1 rounded-sm bg-muted mt-1.5">
                  <div className="h-1 rounded-sm transition-[width] duration-300" style={{ width: `${pct}%`, background: look.color }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 px-4 py-3 bg-panel border-t border-border flex-wrap">
        <div><p className="eyebrow text-faint text-[10px]">Expected</p><p className="num font-semibold text-[#f2f6fa]">{p.expectedFps}</p></div>
        <div><p className="eyebrow text-faint text-[10px]">Battery</p><p className="num font-semibold text-[#f2f6fa]">{batteryRange(wh, p.drawWatts)}</p></div>
        <div className="flex-1" />
        <a href={`#/game/${game.appId}`} className="inline-flex items-center gap-1.5 min-h-10 text-sm font-bold text-brand-text hover:text-[#b3d8ff]">Full preset <Icon name="arrow-right" /></a>
      </div>
    </div>
  );
}

// ───────────────────────── Tiles ─────────────────────────

export function GameTile({ game, meta, facts, ready, reports }: { game: GameRef; meta?: CatalogGame; facts?: GameFacts; ready?: boolean; reports?: number }) {
  const { has } = useLibrary();
  return (
    <a
      href={`#/game/${game.appId}`}
      className="group flex flex-col rounded-lg overflow-hidden bg-card border border-border hover:border-[#3d5878] hover:-translate-y-0.5 transition-all duration-150"
    >
      <div className="relative">
        <GameArt appId={game.appId} name={game.name} image={game.image ?? meta?.image} className="w-full aspect-[460/215]" />
        <div className="absolute top-1.5 right-1.5 flex gap-1">
          {has(game.appId) && (
            <span className="w-6 h-6 rounded-full bg-black/75 flex items-center justify-center" title="In your library">
              <Icon name="bookmark-check" className="w-3.5 h-3.5 text-brand-text" />
            </span>
          )}
          {facts?.deck === 3 && (
            <span className="w-6 h-6 rounded-full bg-black/75 flex items-center justify-center" title="Steam Deck Verified">
              <Icon name="check" className="w-3.5 h-3.5 text-[#6fd35a]" />
            </span>
          )}
        </div>
      </div>
      <div className="px-3 pt-2.5 pb-3 flex flex-col gap-1.5 min-w-0">
        <span className="text-sm font-semibold truncate">{game.name}</span>
        <span className="flex items-center gap-2 min-w-0 flex-wrap">
          {facts?.tier && <TierBadge tier={facts.tier} />}
          {meta && meta.reviews > 0 && (
            <span className="num text-xs text-muted-foreground"><span style={{ color: reviewTone(meta.positivePct) }}>{meta.positivePct}%</span> · {compact(meta.reviews)}</span>
          )}
          {!facts?.tier && !meta && ready && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><PresetPips /> Presets</span>}
          {!!reports && <span className="num text-xs text-brand-text">{reports} {reports === 1 ? 'report' : 'reports'}</span>}
        </span>
      </div>
    </a>
  );
}

// ───────────────────────── Library ─────────────────────────

function Library({ ready, facts }: { ready: (appId: number) => boolean; facts?: Map<number, GameFacts> | null }) {
  const { library, remove, undo, lastRemoved } = useLibrary();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useStored('library-sort', 'recent');
  const [tier, setTier] = useState('all');
  const tierOf = (appId: number) => normalizeTier(facts?.get(appId)?.tier);

  const counts = new Map<string, number>();
  for (const e of library) counts.set(tierOf(e.appId), (counts.get(tierOf(e.appId)) ?? 0) + 1);
  const tierChoice = tier !== 'all' && !counts.has(tier) ? 'all' : tier;

  const visible = library
    .filter((e) => !search.trim() || fold(e.name).includes(fold(search)))
    .filter((e) => tierChoice === 'all' || tierOf(e.appId) === tierChoice)
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name)
      : sort === 'tier' ? TIER_ORDER.indexOf(tierOf(a.appId)) - TIER_ORDER.indexOf(tierOf(b.appId)) || a.name.localeCompare(b.name)
        : b.added.localeCompare(a.added));

  return (
    <section className="card p-[18px] flex flex-col gap-3" aria-labelledby="library-title">
      <div className="flex justify-between items-center gap-3">
        <h3 id="library-title" className="font-heading text-[19px] font-bold">Your library</h3>
        <span className="eyebrow text-faint">{library.length} {library.length === 1 ? 'game' : 'games'}</span>
      </div>
      {lastRemoved && (
        <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 fade-in">
          <p className="flex-1 text-sm truncate">Removed {lastRemoved.name}</p>
          <button type="button" className="btn-ghost min-h-8 px-2 text-brand-text" onClick={undo}>Undo</button>
        </div>
      )}
      {library.length === 0 ? (
        <div className="border border-dashed border-border-strong rounded-md p-[18px] text-center flex flex-col items-center gap-1">
          <Icon name="bookmark-plus" className="w-5 h-5 text-muted-foreground" />
          <p className="font-semibold">Nothing saved yet</p>
          <p className="text-[13px] text-muted-foreground">Open a game and press Add to library to keep its presets one tap away. Saved in this browser.</p>
        </div>
      ) : (
        <>
          <input className="field w-full h-9" placeholder="Search your library" aria-label="Search your library" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex gap-2">
            <select className="field h-9 flex-1 min-w-0" aria-label="Sort library" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">Recently added</option>
              <option value="name">Name</option>
              <option value="tier">ProtonDB tier</option>
            </select>
            <select className="field h-9 flex-1 min-w-0" aria-label="Filter by ProtonDB tier" value={tierChoice} onChange={(e) => setTier(e.target.value)}>
              <option value="all">All tiers ({library.length})</option>
              {TIER_ORDER.filter((t) => counts.has(t)).map((t) => <option key={t} value={t}>{capitalize(t)} ({counts.get(t)})</option>)}
            </select>
          </div>
          {(search || tierChoice !== 'all') && <button type="button" className="btn-ghost min-h-8 self-start px-2 text-brand-text" onClick={() => { setSearch(''); setTier('all'); }}>Clear filters</button>}
          {visible.length === 0 ? (
            <p className="text-sm text-muted-foreground py-3 text-center">No library games match these filters.</p>
          ) : (
            <div className="flex flex-col -mx-2">
              {visible.map((e) => (
                <div key={e.appId} className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/60 transition-colors">
                  <a href={`#/game/${e.appId}`} className="flex flex-1 min-w-0 items-center gap-3">
                    <GameArt appId={e.appId} name={e.name} image={e.image} className="w-[76px] aspect-[460/215] rounded-sm shrink-0" />
                    <span className="min-w-0 flex flex-col gap-0.5">
                      <span className="text-sm font-semibold truncate">{e.name}</span>
                      <span className="flex items-center gap-2">
                        <TierBadge tier={facts?.get(e.appId)?.tier} />
                        {ready(e.appId) && <PresetPips />}
                      </span>
                    </span>
                  </a>
                  <button type="button" className="btn-ghost btn-icon w-9 h-9" aria-label={`Remove ${e.name}`} onClick={() => remove(e.appId)}>
                    <Icon name="trash-2" className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ───────────────────────── Every Steam game ─────────────────────────

const SORTS: [string, string][] = [['popular', 'Most reviewed'], ['rated', 'Top rated'], ['newest', 'Newest'], ['oldest', 'Oldest'], ['name', 'A–Z']];
const TH = 'px-3.5 py-2.5 eyebrow text-faint text-left border-b border-border whitespace-nowrap';
const TD = 'px-3.5 py-2.5 border-b border-[#1a2533] align-middle';

function Browse({ query, ready, settings, reportCounts, device, facts }: {
  query: string;
  ready: (appId: number) => boolean;
  settings: Map<number, DeviceId[]>;
  reportCounts: Map<number, number>;
  device: DeviceId;
  facts?: Map<number, GameFacts> | null;
}) {
  const [catalog, failed, retry] = useLoad(loadCatalog, []);
  const [year, setYear] = useState('all');
  const [sort, setSort] = useState('popular');
  const [show, setShow] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const term = fold(useDeferredValue(query).trim());
  const games = catalog?.games ?? [];

  const years = useMemo(() => {
    const m = new Map<number, number>();
    for (const g of games) m.set(Math.floor(g.released / 10000), (m.get(Math.floor(g.released / 10000)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[0] - a[0]);
  }, [games]);

  const showCounts = useMemo(() => ({
    presets: games.filter((g) => ready(g.appId)).length,
    reports: games.filter((g) => reportCounts.has(g.appId)).length,
  }), [games, ready, reportCounts]);

  const visible = useMemo(() => {
    let rows = games;
    if (term) rows = rows.filter((g) => fold(g.name).includes(term));
    if (year !== 'all') rows = rows.filter((g) => Math.floor(g.released / 10000) === Number(year));
    if (show === 'presets') rows = rows.filter((g) => ready(g.appId));
    if (show === 'reports') rows = rows.filter((g) => reportCounts.has(g.appId));
    const sorted = [...rows];
    // A search puts the closest name match first, then the usual order.
    const closeness = (g: CatalogGame) => (!term ? 0 : fold(g.name) === term ? 0 : fold(g.name).startsWith(term) ? 1 : 2);
    sorted.sort((a, b) => closeness(a) - closeness(b) || (
      sort === 'newest' ? b.released - a.released || b.reviews - a.reviews
        : sort === 'oldest' ? a.released - b.released || b.reviews - a.reviews
          : sort === 'rated' ? ratingOf(b) - ratingOf(a) || b.reviews - a.reviews
            : sort === 'name' ? a.name.localeCompare(b.name)
              : b.reviews - a.reviews || b.released - a.released));
    return sorted;
  }, [games, term, year, sort, show, ready, reportCounts]);

  const filtered = year !== 'all' || sort !== 'popular' || show !== 'all';
  const shown = Math.min(limit, visible.length);
  const first = games.length ? Math.floor(games[games.length - 1].released / 10000) : 0;
  const reset = () => setLimit(PAGE);

  return (
    <section className="flex flex-col gap-3.5">
      <SectionHeader
        title={term ? 'Search results' : 'Every Steam game'}
        subtitle={term ? `For "${query.trim()}"` : games.length ? `${games.length.toLocaleString('en-US')} games released on Steam, ${first} to today` : 'Every game released on Steam'}
        action={catalog && (
          <div role="group" aria-label="Sort games" className="flex flex-wrap gap-0.5 rounded-md bg-panel border border-border p-[3px]">
            {SORTS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={sort === k} onClick={() => { setSort(k); reset(); }}
                className={`min-h-[34px] px-3 rounded-sm text-[13px] font-semibold cursor-pointer transition-colors ${sort === k ? 'bg-muted text-[#f2f6fa]' : 'text-muted-foreground hover:text-foreground'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
      />

      {failed ? (
        <ErrorRow text="Couldn't load the game list." onRetry={retry} />
      ) : !catalog ? (
        <div className="flex flex-col gap-1.5">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-14 rounded-md" />)}</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select className="field h-9 w-44" aria-label="Release year" value={year} onChange={(e) => { setYear(e.target.value); reset(); }}>
              <option value="all">All years ({games.length.toLocaleString('en-US')})</option>
              {years.map(([y, n]) => <option key={y} value={y}>{y} ({n.toLocaleString('en-US')})</option>)}
            </select>
            <select className="field h-9 w-64" aria-label="Show games" value={show} onChange={(e) => { setShow(e.target.value); reset(); }}>
              <option value="all">All games</option>
              <option value="presets">With {getHandheld(device).shortName} presets ({showCounts.presets.toLocaleString('en-US')})</option>
              <option value="reports">With player reports ({showCounts.reports.toLocaleString('en-US')})</option>
            </select>
            {filtered && <button type="button" className="btn-ghost min-h-9 text-brand-text" onClick={() => { setYear('all'); setSort('popular'); setShow('all'); reset(); }}>Clear filters</button>}
          </div>

          {visible.length === 0 ? (
            <EmptyState icon="search-x" title="No games match" body={term ? 'Check the spelling or try a shorter part of the title.' : 'Try another year or clear the filters.'} />
          ) : (
            <div className="rounded-lg border border-border bg-[#0f161f] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-sm">
                  <thead className="bg-panel">
                    <tr>
                      <th scope="col" className={TH}>Game</th>
                      <th scope="col" className={TH}>Released</th>
                      <th scope="col" className={TH}>Steam reviews</th>
                      <th scope="col" className={TH}>ProtonDB</th>
                      <th scope="col" className={TH}>Steam Deck</th>
                      <th scope="col" className={TH}>DeckTune</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.slice(0, shown).map((g) => {
                      const f = facts?.get(g.appId);
                      const hasPresets = settings.has(g.appId) && ready(g.appId);
                      const n = reportCounts.get(g.appId);
                      return (
                        <tr key={g.appId} className="group hover:bg-[#131c27] transition-colors">
                          <td className={TD}>
                            <a href={`#/game/${g.appId}`} className="flex items-center gap-3 min-w-0">
                              <GameArt appId={g.appId} name={g.name} image={g.image} className="w-[76px] aspect-[460/215] rounded-sm shrink-0" />
                              <span className="flex flex-col min-w-0">
                                <span className="font-semibold text-foreground group-hover:text-brand-text transition-colors truncate max-w-[22rem]">{g.name}</span>
                                <span className="num text-[11px] text-faint">{g.appId}</span>
                              </span>
                            </a>
                          </td>
                          <td className={`${TD} num text-[13px] text-[#b8c4d2] whitespace-nowrap`}>{formatDate(g.released)}</td>
                          <td className={TD}>
                            {g.reviews === 0 ? <span className="text-[13px] text-faint">No reviews yet</span> : (
                              <span className="flex items-center gap-2.5 whitespace-nowrap">
                                <span className="w-14 h-1 rounded-sm bg-muted shrink-0"><span className="block h-1 rounded-sm" style={{ width: `${g.positivePct}%`, background: reviewTone(g.positivePct) }} /></span>
                                <span className="num text-[13px]" style={{ color: reviewTone(g.positivePct) }}>{g.positivePct}%</span>
                                <span className="num text-xs text-faint">{compact(g.reviews)}</span>
                              </span>
                            )}
                          </td>
                          <td className={TD}>{f?.tier ? <TierBadge tier={f.tier} /> : <span className="text-[13px] text-faint">—</span>}</td>
                          <td className={`${TD} whitespace-nowrap`}><DeckStatus deck={f?.deck} /></td>
                          <td className={`${TD} whitespace-nowrap`}>
                            <span className="flex items-center gap-2.5">
                              {hasPresets && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" title="Max Battery, Optimal and Max Performance presets"><PresetPips />Presets</span>}
                              {!!n && <span className="num text-xs text-brand-text">{n} {n === 1 ? 'report' : 'reports'}</span>}
                              {!hasPresets && !n && <span className="text-[13px] text-faint">—</span>}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-panel flex-wrap">
                <span className="num text-xs text-faint">Showing {shown.toLocaleString('en-US')} of {visible.length.toLocaleString('en-US')} games</span>
                {shown < visible.length && <button type="button" className="btn-ghost min-h-9 text-brand-text" onClick={() => setLimit(shown + PAGE * 2)}>Show more</button>}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
