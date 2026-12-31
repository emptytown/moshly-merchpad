/**
 * AppShell — persistent layout wrapper with bottom tab navigation.
 * Look: the Moshly kit (tokens + .m-tabbar), following the Shell's skin and day/night.
 */

import { Link, useLocation } from 'wouter';
import { ShoppingBag, Zap, BarChart3, Settings, ArrowLeft, Warehouse } from 'lucide-react';
import { useMerchPad } from '../contexts/MerchPadContext';
import { cn } from '../lib/utils';
import { inShell, goHome } from '../lib/shell';
import SyncNotice from './SyncNotice';
import logoUrl from '../../../assets/moshly-merchpad-logo-svg.svg';
import { t } from '../lib/lang';

const HUB_URL = import.meta.env.VITE_MOSHLY_HUB_URL ?? 'https://moshly.io';

const NAV_ITEMS = [
  // Left to right as Filipe set it: Tally ends on the right, under the thumb
  { path: '/settings', label: t('Settings'), icon: Settings },
  { path: '/detail', label: t('Stats'), icon: BarChart3 },
  // Only once the user has created a warehouse (or van, shop…)
  { path: '/stock', label: t('Stock'), icon: Warehouse },
  { path: '/', label: t('Office'), icon: ShoppingBag },
  { path: '/tally', label: t('Tally'), icon: Zap },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { state } = useMerchPad();
  const navItems = NAV_ITEMS.filter(i => i.path !== '/stock' || state.settings.warehouseEnabled);

  return (
    <div className="min-h-screen bg-background text-foreground lg:flex lg:justify-center">
    <div className="flex flex-col min-h-screen w-full lg:max-w-[430px] lg:relative">
      <SyncNotice />
      {/* Top bar, outside the Moshly frame only: inside it the Shell's bar is the app's bar. */}
      <header hidden={inShell} aria-hidden={inShell || undefined}
        className={cn('mp-topbar sticky top-0 z-40 flex items-center justify-between px-4 py-3', inShell && '!hidden')}
>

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
            className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--nb-muted)] hover:text-foreground transition-colors"
          >
            <ArrowLeft size={13} />
            Moshly
          </button>
        ) : (
          <a
            href={HUB_URL}
            className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--nb-muted)] hover:text-foreground transition-colors"
          >
            <ArrowLeft size={13} />
            {t('Back to Moshly')}
          </a>
        )}
      </header>

      {/* Main content */}
      <main className="flex-1 overflow-auto pb-[calc(var(--mp-nav-h)+16px)] lg:pb-0">
        {children}
      </main>

      {/* Bottom navigation: the Moshly kit's tab bar (.m-tabbar), same family as the Shell's bar.
          Fixed height (--mp-nav-h), so sticky bars above it (Tally) sit exactly on top of it. */}
      <nav className="mp-bottom-nav m-tabbar" aria-label="MerchPad">
        {navItems.map(({ path, label, icon: Icon }) => {
          const isActive = path === '/' ? location === '/' : location.startsWith(path);
          return (
            <Link key={path} href={path} className="m-tab" aria-current={isActive ? 'page' : undefined}>
              <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
    </div>
  );
}
