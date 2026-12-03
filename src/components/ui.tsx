import { useState, type ReactNode } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, ArrowRightLeft, BatteryFull, BatteryMedium, BookOpen, BookmarkCheck, BookmarkPlus,
  Calculator, CalendarRange, Check, CircleAlert, CircleCheck, CircleHelp, CircleX, Copy, Cpu, ExternalLink, Fan, Flame,
  Gamepad2, Gauge, GraduationCap, Grid2x2, HardDrive, Info, Library, Lightbulb, ListChecks, Map as MapIcon, MemoryStick,
  MessageSquareText, Microchip, Minus, Monitor, Package, Plus, RefreshCw, RotateCcw, Scaling, ScanEye, Search, SearchX,
  ShieldCheck, SlidersHorizontal, Sparkles, Split, ThumbsUp, Timer, Trash2, TriangleAlert, Users, WifiOff, Wrench, Zap,
  PenLine, MessageCircle, X, Send, LoaderCircle, UserRound, Clock, Flag, ThumbsDown, Pencil, Megaphone, Funnel, Trophy, type LucideIcon,
} from 'lucide-react';
import { artUrls, type GameFacts } from '../lib/data';

const ICONS: Record<string, LucideIcon> = {
  activity: Activity, 'arrow-left': ArrowLeft, 'arrow-right': ArrowRight, 'arrow-right-left': ArrowRightLeft,
  'battery-full': BatteryFull, 'battery-medium': BatteryMedium, 'book-open': BookOpen, 'bookmark-check': BookmarkCheck,
  'bookmark-plus': BookmarkPlus, calculator: Calculator, 'calendar-range': CalendarRange, check: Check,
  'circle-alert': CircleAlert, 'circle-check': CircleCheck, 'circle-help': CircleHelp, 'circle-x': CircleX, copy: Copy,
  cpu: Cpu, 'external-link': ExternalLink, fan: Fan, flame: Flame, 'gamepad-2': Gamepad2, gauge: Gauge,
  'graduation-cap': GraduationCap, 'grid-2x2': Grid2x2, 'hard-drive': HardDrive, info: Info, library: Library,
  lightbulb: Lightbulb, 'list-checks': ListChecks, map: MapIcon, 'memory-stick': MemoryStick, 'message-square-text': MessageSquareText,
  'message-circle': MessageCircle, microchip: Microchip, minus: Minus, monitor: Monitor, package: Package, plus: Plus,
  'refresh-cw': RefreshCw, 'rotate-ccw': RotateCcw, scaling: Scaling, 'scan-eye': ScanEye, search: Search, 'search-x': SearchX,
  'shield-check': ShieldCheck, 'sliders-horizontal': SlidersHorizontal, sparkles: Sparkles, split: Split, 'thumbs-up': ThumbsUp,
  timer: Timer, 'trash-2': Trash2, 'triangle-alert': TriangleAlert, users: Users, 'wifi-off': WifiOff, wrench: Wrench, zap: Zap,
  'pen-line': PenLine, x: X, send: Send, 'loader-circle': LoaderCircle, 'user-round': UserRound, clock: Clock,
  flag: Flag, 'thumbs-down': ThumbsDown, pencil: Pencil, megaphone: Megaphone, filter: Funnel, trophy: Trophy,
};

export function Icon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  const C = ICONS[name] ?? Info;
  return <C className={className} aria-hidden="true" />;
}

export function GitHubMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function SectionHeader({ title, subtitle, action }: { icon?: string; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="flex items-end gap-x-4 gap-y-2 flex-wrap">
      <div className="flex-1 min-w-0">
        <h2 className="font-heading text-[26px] font-bold leading-tight text-[#f2f6fa]">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

// Game art: the best Steam image that loads, over the title's initials on a tinted gradient, so a
// game Steam serves no art for still gets a designed tile instead of a broken image.
export function GameArt({ appId, name, image, className = '' }: { appId: number; name: string; image?: string; className?: string }) {
  const urls = artUrls(appId, image);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const initials = name.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w[0] ?? '')).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

  return (
    <div className={`relative overflow-hidden bg-muted ${className}`}>
      <div className="absolute inset-0 flex items-center justify-center bg-[#16202d]" aria-hidden="true">
        <span className="font-heading text-2xl font-bold tracking-wider text-faint">{initials}</span>
      </div>
      {index < urls.length && (
        <img
          key={urls[index]}
          src={urls[index]}
          alt=""
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setIndex((i) => i + 1)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
}

const TIER_TONES: Record<string, string> = {
  platinum: 'bg-[#c3d3e6]/8 text-[#c3d3e6] border-[#c3d3e6]/45',
  gold: 'bg-[#e0c04a]/8 text-[#e0c04a] border-[#e0c04a]/45',
  silver: 'bg-[#b5b5b5]/8 text-[#c4c4c4] border-[#b5b5b5]/45',
  bronze: 'bg-[#d58e4c]/8 text-[#e09a55] border-[#d58e4c]/45',
  borked: 'bg-[#ff7b7b]/8 text-[#ff8f8f] border-[#ff7b7b]/45',
};

export const normalizeTier = (t?: string) => (t?.trim().toLowerCase() || 'unrated');
export const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ProtonDB's own tier colours: a fixed, recognisable scale.
export function TierBadge({ tier, large = false }: { tier?: string; large?: boolean }) {
  const t = normalizeTier(tier);
  return (
    <span className={`inline-flex items-center rounded-sm border font-mono font-semibold uppercase tracking-[0.08em] ${TIER_TONES[t] ?? 'bg-muted text-muted-foreground border-border-strong'} ${large ? 'px-2 py-0.5 text-[11px]' : 'px-1.5 py-px text-[10px]'}`}>
      {t}
    </span>
  );
}

export function DeckVerifiedLine({ facts }: { facts?: GameFacts }) {
  const [icon, label, tone] = facts?.deck === 3 ? ['circle-check', 'Steam Deck Verified', 'text-[#6fd35a]']
    : facts?.deck === 2 ? ['circle-alert', 'Steam Deck Playable', 'text-[#e8b72c]']
      : facts?.deck === 1 ? ['circle-x', 'Unsupported on Steam Deck', 'text-[#ff8f8f]']
        : ['circle-help', facts ? 'Not yet reviewed by Valve' : 'Steam Deck rating not tracked yet', 'text-muted-foreground'];
  return (
    <div className={`flex items-center gap-2 text-sm font-medium ${tone}`}>
      <Icon name={icon} />
      <span>{label}</span>
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost btn-icon"
      aria-label={label}
      title={copied ? 'Copied' : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // clipboard blocked: the text is selectable beside the button
        }
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} className={`w-4 h-4 ${copied ? 'text-emerald-400' : ''}`} />
    </button>
  );
}

export function EmptyState({ icon, title, body, children }: { icon: string; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong bg-panel/60 p-10 text-center">
      <Icon name={icon} className="w-7 h-7 text-muted-foreground" />
      <p className="font-semibold">{title}</p>
      {body && <p className="text-sm text-muted-foreground max-w-sm">{body}</p>}
      {children}
    </div>
  );
}

export function ErrorRow({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-3 card p-4">
      <Icon name="wifi-off" className="w-4 h-4 text-amber-400 shrink-0" />
      <p className="flex-1 text-sm">{text}</p>
      <button type="button" className="btn-outline" onClick={onRetry}>Try again</button>
    </div>
  );
}

// A breadcrumb back to the game list: "GAMES / Elden Ring".
export function BackLink({ label = 'Games', current }: { label?: string; current?: string }) {
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 eyebrow text-faint min-w-0">
      <a href="#/" className="text-muted-foreground hover:text-foreground min-h-8 inline-flex items-center">{label}</a>
      {current && <><span aria-hidden="true">/</span><span className="text-[#c9d3df] truncate">{current}</span></>}
    </nav>
  );
}

// One row of a settings readout, like a line in the Deck's Quick Access menu.
export function Stat({ label, value }: { icon?: string; label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 border-b border-border/70 min-w-0">
      <span className="text-sm text-[#c9d3df] shrink-0">{label}</span>
      <span className="num text-sm text-[#f2f6fa] text-right break-words min-w-0">{value}</span>
    </div>
  );
}

// The three presets' colours, the same everywhere: green for battery, the brand blue for Optimal,
// orange for performance.
export const PRESET_LOOK = {
  MaxBattery: { icon: 'battery-full', title: 'Max Battery', short: 'Battery', color: '#4ade80', text: 'text-[#4ade80]', active: 'border-[#4ade80] bg-[#4ade80]/8' },
  Optimal: { icon: 'gauge', title: 'Optimal', short: 'Optimal', color: '#5aa9ff', text: 'text-brand-text', active: 'border-brand bg-brand/8' },
  MaxPerformance: { icon: 'zap', title: 'Max Performance', short: 'Perf.', color: '#fb923c', text: 'text-[#fb923c]', active: 'border-[#fb923c] bg-[#fb923c]/8' },
} as const;

// Three small bars in the preset colours: "this game has DeckTune presets".
export function PresetPips() {
  return (
    <span className="inline-flex gap-[3px]" aria-hidden="true">
      <span className="w-2 h-3.5 rounded-[2px] bg-[#4ade80]" />
      <span className="w-2 h-3.5 rounded-[2px] bg-brand" />
      <span className="w-2 h-3.5 rounded-[2px] bg-[#fb923c]" />
    </span>
  );
}

// Steam Deck Verified status as one short coloured line.
export function DeckStatus({ deck }: { deck?: number }) {
  if (deck === 3) return <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#6fd35a]"><Icon name="check" className="w-3.5 h-3.5" />Verified</span>;
  if (deck === 2) return <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#e8b72c]"><Icon name="info" className="w-3.5 h-3.5" />Playable</span>;
  if (deck === 1) return <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#ff8f8f]"><Icon name="circle-x" className="w-3.5 h-3.5" />Unsupported</span>;
  return <span className="text-[13px] text-faint">Not rated</span>;
}

// Steam's positive-review colour bands.
export const reviewTone = (pct: number) => (pct >= 80 ? '#7cbcff' : pct >= 50 ? '#e8b72c' : '#ff8f8f');
