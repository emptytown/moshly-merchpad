/**
 * AppShell — persistent layout wrapper with bottom tab navigation
 * Design: "Neon Ledger" — dark glass bottom nav, Moshly accent colors
 */

import { Link, useLocation } from 'wouter';
import { ShoppingBag, Zap, BarChart3, Settings, ArrowLeft } from 'lucide-react';
import { cn } from '../lib/utils';
import { inShell, goHome } from '../lib/shell';
import logoUrl from '../../../assets/moshly-merchpad-logo-svg.svg';

const HUB_URL = import.meta.env.VITE_MOSHLY_HUB_URL ?? 'https://moshly.io';

const NAV_ITEMS = [
  { path: '/', label: 'Office', icon: ShoppingBag },
  { path: '/tally', label: 'Tally', icon: Zap },
  { path: '/detail', label: 'Stats', icon: BarChart3 },
  { path: '/settings', label: 'Settings', icon: Settings },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-screen bg-background text-foreground lg:flex lg:justify-center">
    <div className="flex flex-col min-h-screen w-full lg:max-w-[430px] lg:relative">
      {/* Top bar. Inside the Moshly frame (Browshly) its own bar already shows the app, the app
          menu and credits, so ours stays hidden there; it is still rendered because
          ThemeContext reads its colours to paint the Browshly bar. */}
      <header hidden={inShell} aria-hidden={inShell || undefined}
        className={cn('mp-topbar sticky top-0 z-40 flex items-center justify-between px-4 py-3', inShell && '!hidden')}
        style={{ background: 'var(--popover)', opacity: 0.95, backdropFilter: 'blur(20px)', borderBottom: '1px solid var(--border)' }}>

        {/* Logo + wordmark */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <img src={logoUrl} alt="" className="w-6 h-6" />
          <span className="mp-wordmark font-bold text-base tracking-tight text-foreground" style={{ fontFamily: 'Inter, sans-serif' }}>
            <span className="mp-gradient-text">Merch</span>Pad
          </span>
        </div>

        {/* Back to Moshly — inside the Moshly frame the hub handles this via postMessage */}
        {inShell ? (
          <button
            type="button"
            onClick={goHome}
            className="flex items-center gap-1.5 text-xs font-medium text-[#7B7F93] hover:text-foreground transition-colors"
          >
            <ArrowLeft size={13} />
            Moshly
          </button>
        ) : (
          <a
            href={HUB_URL}
            className="flex items-center gap-1.5 text-xs font-medium text-[#7B7F93] hover:text-foreground transition-colors"
          >
            <ArrowLeft size={13} />
            Back to Moshly
          </a>
        )}
      </header>

      {/* Main content */}
      <main className="flex-1 overflow-auto pb-20 lg:pb-0">
        {children}
      </main>

      {/* Bottom navigation */}
      <nav className="mp-bottom-nav fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around px-2 py-2 lg:sticky lg:bottom-0">
        {NAV_ITEMS.map(({ path, label, icon: Icon }) => {
          const isActive = path === '/' ? location === '/' : location.startsWith(path);
          return (
            <Link key={path} href={path}>
              <button
                className={cn(
                  'mp-nav-item flex flex-col items-center gap-1 px-4 py-2 rounded-xl transition-all duration-150',
                  isActive && 'mp-nav-item--active',
                  isActive ? 'text-[#7C6DFF]' : 'text-[#7B7F93] hover:text-[#A4A7B5]'
                )}
                style={isActive ? { background: 'rgba(107, 92, 255, 0.12)' } : {}}>
                <Icon size={20} strokeWidth={isActive ? 2.5 : 1.8} />
                <span className="mp-nav-label text-[10px] font-semibold tracking-wide uppercase">{label}</span>
              </button>
            </Link>
          );
        })}
      </nav>
    </div>
    </div>
  );
}
