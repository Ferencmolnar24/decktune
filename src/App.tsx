import { lazy, Suspense } from 'react';
import { HANDHELDS, isDevice, type DeviceId } from './lib/handhelds';
import { useRoute, useStored, type Route } from './lib/state';
import { GitHubMark } from './components/ui';
import { Home } from './pages/Home';
import { GamePage } from './pages/Game';
import { GuidePage } from './pages/Guide';
import { CommunityPage } from './pages/Community';

// Set by the GitHub Actions build (owner/repo), for the footer's source link.
const REPO: string = import.meta.env.VITE_GITHUB_REPO ?? '';

// The repair page pulls in three.js, so it loads only when opened.
const RepairPage = lazy(() => import('./pages/Repair'));

export function useDevice(): [DeviceId, (d: DeviceId) => void] {
  const [device, setDevice] = useStored<string>('device', 'oled');
  return [isDevice(device) ? device : 'oled', setDevice];
}

export function App() {
  const route = useRoute();
  // Home and game pages draw their own full-width bands; the other pages sit in the page column.
  const framed = route.page !== 'home' && route.page !== 'game';
  const page = route.page === 'game' ? <GamePage key={route.appId} appId={route.appId} />
    : route.page === 'guide' ? <GuidePage />
      : route.page === 'community' ? <CommunityPage />
        : route.page === 'repair' ? (
          <Suspense fallback={<div className="skeleton h-96 rounded-lg mt-6" />}>
            <RepairPage />
          </Suspense>
        ) : <Home />;
  return (
    <div className="min-h-screen w-full flex flex-col bg-background">
      <TopBar route={route} />
      <main className="w-full flex-1 flex flex-col">
        {framed ? <div className="container-page pt-6 pb-16 flex flex-col gap-10">{page}</div> : page}
      </main>
      <Footer />
    </div>
  );
}

// The handheld outline: screen in the middle, a stick either side.
export function Logo() {
  return (
    <svg width="34" height="22" viewBox="0 0 34 22" fill="none" aria-hidden="true" className="text-brand shrink-0">
      <rect x="1" y="1" width="32" height="20" rx="6" stroke="currentColor" strokeWidth="1.6" />
      <rect x="10" y="5" width="14" height="12" rx="1.5" fill="currentColor" fillOpacity=".22" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="5.6" cy="8" r="1.7" fill="currentColor" />
      <circle cx="28.4" cy="14" r="1.7" fill="currentColor" />
    </svg>
  );
}

function NavLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center px-3 sm:px-3.5 min-h-12 sm:min-h-16 font-semibold transition-colors ${active ? 'text-[#f2f6fa] shadow-[inset_0_-2px_0_var(--color-brand)]' : 'text-muted-foreground hover:text-foreground'}`}
    >
      {label}
    </a>
  );
}

function TopBar({ route }: { route: Route }) {
  const [device, setDevice] = useDevice();
  return (
    <header className="bg-panel border-b border-border">
      <div className="container-page flex items-center gap-x-6 gap-y-1 flex-wrap min-h-16">
        <a href="#/" className="flex items-center gap-2.5 py-3" aria-label="DeckTune home">
          <Logo />
          <span className="font-heading text-[22px] font-bold tracking-[0.08em] leading-none">DECK<span className="text-brand">TUNE</span></span>
        </a>

        <nav aria-label="Main" className="flex items-stretch flex-wrap -mx-3 sm:mx-0 order-3 md:order-none w-full md:w-auto">
          <NavLink href="#/" label="Games" active={route.page === 'home' || route.page === 'game'} />
          <NavLink href="#/community" label="Community" active={route.page === 'community'} />
          <NavLink href="#/guide" label="Tune it yourself" active={route.page === 'guide'} />
          <NavLink href="#/repair" label="Repair & upgrade" active={route.page === 'repair'} />
        </nav>

        <div className="flex-1" />
        <div className="flex items-center gap-2.5">
          <label htmlFor="device-select" className="eyebrow text-faint hidden sm:block">Handheld</label>
          <select
            id="device-select"
            className="field h-9.5 font-semibold cursor-pointer bg-background min-w-[12rem]"
            value={device}
            onChange={(e) => isDevice(e.target.value) && setDevice(e.target.value)}
          >
            <optgroup label="Steam Deck">
              {HANDHELDS.filter((h) => h.family === 'deck').map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </optgroup>
            <optgroup label="ROG Ally">
              {HANDHELDS.filter((h) => h.family === 'ally').map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </optgroup>
          </select>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border bg-panel">
      <div className="container-page py-7 flex flex-col sm:flex-row gap-4 justify-between text-[13px] text-faint">
        <div className="flex flex-col gap-1 max-w-2xl">
          <p>DeckTune is free and community-run. Not affiliated with Valve, ASUS, Microsoft or ProtonDB.</p>
          <p>Game data from the Steam store and ProtonDB, refreshed daily. Player reports are posted publicly on GitHub. The 3D Steam Deck is built from Valve's official CAD (CC BY-NC-SA 4.0).</p>
        </div>
        {REPO && (
          <a className="flex items-center gap-2 text-muted-foreground hover:text-foreground self-start min-h-8" href={`https://github.com/${REPO}`} target="_blank" rel="noreferrer">
            <GitHubMark /> Source on GitHub
          </a>
        )}
      </div>
    </footer>
  );
}
