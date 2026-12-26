/**
 * Tally Counter — offline-first sale mode  (MerchPad 2.0)
 * Design: "Neon Ledger" — glowing stock-stroke cards, large tally numbers
 *
 * Modes (switched from the radial menu orb in the sticky bar):
 *  1. TALLY mode (default) — + tap instantly records a single-item sale.
 *     Big number on card = cumulative session-sold count (persists across sales).
 *     Card undo arrow voids that variant's latest sale (single-item sales only).
 *  2. REGISTER mode — build a basket (capped at road stock); the single-row bar
 *     holds cart · "Confirm €total" · menu. Confirm opens the cash drawer modal
 *     (items, money received, change, numpad); a typed amount below the total
 *     goes to the shortfall flow (discount / seller debt). Card undo arrow takes
 *     one unit back out of the basket. Switching to Tally with a basket asks first.
 *
 * Menu Undo walks an undo stack (sales and card undos), persisted per project +
 * session in IndexedDB settings. Session status (type, seller, show, End sale)
 * sits collapsed below the cards.
 *
 * Key state:
 *  - sessionSold: Record<variantId, number>  — cumulative sold this session
 *  - tally.items: current basket (resets after each confirmed sale in Register mode)
 *  - undoStack: UndoEntry[] — menu Undo history for the active session
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import { useLocation } from 'wouter';
import {
  Minus, Plus, RotateCcw, Trash2, CheckCircle2, Zap, ShoppingBag,
  StopCircle, Archive, Info, ChevronDown, ChevronUp, ChevronRight, Delete, Package, X, ShoppingCart, LayoutGrid, List,
} from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { getDB, getSetting, setSetting, ProductVariant, SaleSession, TeamMember, TallyBatch, projectTags } from '../lib/db';
import { cn, tint } from '../lib/utils';
import { SpeedRabbit } from '../components/SpeedRabbit';
import '../vendor/RadialDial.css';

// ── Undo stack entries (menu Undo) ─────────────────────────────────────────
interface UndoEntry {
  /** 'sale': a confirmed sale (undo voids it) · 'void': a card undo (undo restores the sale) */
  kind: 'sale' | 'void';
  batchId: string;
  sessionId: string;
}
const UNDO_STACK_LIMIT = 200;

// ── Euro denominations for quick-amount buttons ────────────────────────────
const EURO_DENOMS = [1, 2, 5, 10, 20, 50, 100];

// ── Stock stroke helper ────────────────────────────────────────────────────
function stockStrokeClass(status: string) {
  switch (status) {
    case 'high':   return 'mp-card-stock-high';
    case 'medium': return 'mp-card-stock-medium';
    case 'low':    return 'mp-card-stock-low';
    case 'empty':  return 'mp-card-stock-empty';
    default:       return '';
  }
}

// ── Tally Card ─────────────────────────────────────────────────────────────

const COUNTER_COLOR_TALLY    = 'var(--mp-ok)';
const COUNTER_COLOR_REGISTER = 'var(--mp-accent)';

interface TallyCardProps {
  variant: ProductVariant;
  /** Optional product-level subtitle shown below the identity label */
  subtitle?: string;
  liveStock: number;
  /** Cumulative units sold this session for this variant */
  sessionSoldQty: number;
  /** Current basket qty (Register mode) */
  basketQty: number;
  stockStatus: string;
  tallyMode: boolean;
  /** True when remaining road stock reaches 0 */
  effectivelyEmpty: boolean;
  onIncrement: () => void;
  onDecrement: () => void;
  /** Tally mode: void this variant's latest sale. (Register mode uses onDecrement: last basket tap) */
  onUndo: () => void;
  onInstantSell: () => void;
  allowMidSaleRestock: boolean;
  warehouseStock: number;
  onRestock: (qty: number) => void;
  symbol: string;
}

/** Returns the font-size class for the identity label based on character length.
 *  Sizes are 80% of the original 36/30/24/20px scale, so longer names stay readable. */
function identityLabelFontClass(label: string): string {
  if (label.length <= 2) return 'text-[29px]';
  if (label.length <= 4) return 'text-2xl';
  if (label.length <= 8) return 'text-[19px]';
  return 'text-base';
}

/** The distinguishing label shown large on the card.
 *  Uses attribute values when present (e.g. "M", "Black · L"),
 *  falls back to the full variant name for attribute-free products. */
function resolveIdentityLabel(variant: ProductVariant): string {
  const attributeValues = Object.values(variant.attributes);
  return attributeValues.length > 0 ? attributeValues.join(' · ') : variant.name;
}

function TallyCard({
  variant, subtitle, liveStock, sessionSoldQty, basketQty, stockStatus,
  tallyMode, effectivelyEmpty, onIncrement, onDecrement, onUndo, onInstantSell,
  allowMidSaleRestock, warehouseStock, onRestock, symbol,
}: TallyCardProps) {
  const [bumping, setBumping] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showRestockPicker, setShowRestockPicker] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);

  const isEmpty = tallyMode ? (liveStock <= 0) : stockStatus === 'empty';
  // Register mode: basket already holds every unit left on the road
  const atBasketLimit = !tallyMode && basketQty >= (variant.roadStock ?? liveStock);
  // Tally mode: cumulative session total. Register mode: basket qty only.
  const displayQty = tallyMode ? sessionSoldQty : basketQty;

  const identityLabel = resolveIdentityLabel(variant);
  const identityFontClass = identityLabelFontClass(identityLabel);

  // Ring color: green in tally, purple in register, null (muted) when zero
  const counterRingColor = displayQty > 0
    ? (tallyMode ? COUNTER_COLOR_TALLY : COUNTER_COLOR_REGISTER)
    : null;

  const stockColor = { high: 'var(--mp-ok)', medium: 'var(--mp-warn)', low: 'var(--mp-danger)', empty: 'var(--mp-danger)' }[stockStatus] ?? 'var(--nb-muted)';

  useEffect(() => {
    if (!showInfo) return;
    function handleOutsideClick(e: MouseEvent) {
      if (infoRef.current && !infoRef.current.contains(e.target as Node)) setShowInfo(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showInfo]);

  function handleIncrementTap(e: React.MouseEvent) {
    e.stopPropagation();
    if (tallyMode) {
      onInstantSell();
      if (!isEmpty) { setBumping(true); setTimeout(() => setBumping(false), 200); }
      return;
    }
    if (isEmpty) return;
    if (!atBasketLimit) {
      setBumping(true);
      setTimeout(() => setBumping(false), 200);
    }
    onIncrement(); // parent refuses (with a toast) when the basket is at the stock limit
  }

  return (
    <div className={cn(
      'mp-card flex flex-col p-3 select-none transition-all',
      stockStrokeClass(stockStatus),
      isEmpty && 'opacity-50',
    )}>

      {/* Identity headline + info button */}
      <div className="flex items-start justify-between mb-1">
        <div className="flex-1 mr-1 min-w-0">
          <p className={cn('font-black leading-none tracking-tight truncate', identityFontClass)}>
            {identityLabel}
          </p>
          {subtitle && (
            <p className="text-[11px] text-muted-foreground/70 truncate mt-0.5 leading-tight">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex-shrink-0 relative" ref={infoRef}>
          <button
            onClick={e => { e.stopPropagation(); setShowInfo(v => !v); }}
            aria-label="Variant info"
            className="w-11 h-11 -mt-2.5 -mr-2.5 flex items-center justify-center">
            <span className="w-6 h-6 rounded-full flex items-center justify-center transition-colors"
              style={{ background: showInfo ? 'color-mix(in srgb, var(--mp-accent) 25%, transparent)' : 'color-mix(in srgb, var(--mp-accent) 10%, transparent)', color: 'var(--mp-accent)' }}>
              <Info size={13} />
            </span>
          </button>
          {showInfo && (
            <div className="mp-variant-info-popup absolute top-9 right-0 z-50 w-44 rounded-xl p-3 shadow-2xl animate-fade-in"
              style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}>
              <p className="text-[10px] font-bold text-[color:var(--mp-accent)] uppercase tracking-wider mb-2">Variant Info</p>
              <div className="space-y-1.5">
                {Object.entries(variant.attributes).map(([key, val]) => (
                  <div key={key} className="flex items-center justify-between">
                    <span className="text-[10px] text-[color:var(--nb-muted)] capitalize">{key}</span>
                    <span className="text-[10px] font-semibold text-[color:var(--nb-muted)]">{val}</span>
                  </div>
                ))}
                <div className="border-t border-[color:var(--nb-line)] pt-1.5 mt-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[color:var(--nb-muted)]">Road stock</span>
                    <span className="text-[10px] font-bold" style={{ color: stockColor }}>{variant.roadStock ?? liveStock}</span>
                  </div>
                  {(variant.warehouseStock ?? 0) > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[color:var(--nb-muted)]">Warehouse</span>
                    <span className="text-[10px] font-semibold text-[color:var(--nb-muted)]">{variant.warehouseStock ?? 0}</span>
                  </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[color:var(--nb-muted)]">Price</span>
                    <span className="text-[10px] font-semibold text-[color:var(--nb-muted)]">{symbol}{variant.price.toFixed(2)}</span>
                  </div>
                  {variant.sku && (
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-[color:var(--nb-muted)]">SKU</span>
                      <span className="text-[10px] font-semibold text-[color:var(--nb-muted)] mp-mono">{variant.sku}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tally counter ring — green (tally) or purple (register), muted at zero */}
      <div className="flex items-center justify-center py-3">
        <div
          className={cn('w-14 h-14 rounded-full flex items-center justify-center transition-all duration-150', bumping && 'animate-counter-bump')}
          style={{
            border: `2px solid ${counterRingColor ?? 'var(--border)'}`,
            background: counterRingColor ? `${tint(counterRingColor, 10)}` : 'transparent',
          }}>
          <span
            className="text-xl font-black mp-mono leading-none"
            style={{ color: counterRingColor ?? 'var(--muted-foreground)' }}>
            {displayQty}
          </span>
        </div>
      </div>

      {/* Undo / + controls — undo: Tally voids this variant's last sale, Register takes the last tap back out of the basket */}
      <div className="flex items-center gap-1.5 mb-2">
        <button
          onClick={e => { e.stopPropagation(); tallyMode ? onUndo() : onDecrement(); }}
          disabled={tallyMode ? sessionSoldQty === 0 : basketQty === 0}
          aria-label={tallyMode ? `Undo last ${identityLabel} sale` : `Remove one ${identityLabel} from basket`}
          className="mp-card-undo flex-1 flex items-center justify-center h-11 rounded-lg transition-all active:scale-95 disabled:opacity-30"
          style={{ background: 'var(--nb-paper)', border: '1px solid var(--nb-line-strong)' }}>
          <RotateCcw size={16} className="text-[color:var(--nb-muted)]" />
        </button>
        <button
          onClick={handleIncrementTap}
          aria-label={tallyMode ? `Sell one ${identityLabel}` : `Add one ${identityLabel} to basket`}
          className="flex-[2] flex items-center justify-center h-11 rounded-lg font-bold text-[color:var(--nb-on)] transition-all active:scale-95"
          style={{
            background: tallyMode
              ? 'var(--mp-ok-fill)'
              : 'var(--mp-primary-fill)',
            opacity: isEmpty || atBasketLimit ? 0.4 : 1,
          }}>
          <Plus size={16} />
        </button>
      </div>

      {/* Mid-sale restock (Tally mode only, when enabled + warehouse has stock) */}
      {tallyMode && allowMidSaleRestock && warehouseStock > 0 && (
        <div className="mb-1">
          {!showRestockPicker ? (
            <button
              onClick={() => setShowRestockPicker(true)}
              className="w-full flex items-center justify-center gap-1 h-11 rounded-lg text-xs font-semibold transition-all active:scale-95"
              style={{ background: 'color-mix(in srgb, var(--mp-warn) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 20%, transparent)', color: 'var(--mp-warn)' }}>
              <Package size={10} /> Restock (WH: {warehouseStock})
            </button>
          ) : (
            <div className="flex items-center gap-1 justify-between">
              {[1, 2, 5, 10].filter(q => q <= warehouseStock).map(q => (
                <button key={q}
                  onClick={() => { onRestock(q); setShowRestockPicker(false); }}
                  className="flex-1 h-11 rounded-lg text-xs font-bold transition-all active:scale-90"
                  style={{ background: 'color-mix(in srgb, var(--mp-warn) 15%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 30%, transparent)', color: 'var(--mp-warn)' }}>
                  +{q}
                </button>
              ))}
              <button
                onClick={() => setShowRestockPicker(false)}
                className="flex-1 h-11 rounded-lg text-xs font-bold text-[color:var(--nb-muted)] transition-all active:scale-90"
                style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}>
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      {/* Price / running total */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground mp-mono">{symbol}{variant.price.toFixed(2)}</span>
        {!tallyMode && basketQty > 0 ? (
          <span className="text-xs font-bold mp-mono text-foreground">
            {symbol}{(basketQty * variant.price).toFixed(2)}
          </span>
        ) : tallyMode ? (
          (() => {
            const remainingStock = variant.roadStock ?? liveStock;
            if (remainingStock <= 0) return <span className="text-xs font-bold mp-mono text-[color:var(--mp-danger)]">Out</span>;
            if (remainingStock <= 3)  return <span className="text-xs font-bold mp-mono text-[color:var(--mp-warn)]">{remainingStock} Left</span>;
            return <span className="text-xs font-bold mp-mono text-[color:var(--mp-ok)]">{remainingStock} Left</span>;
          })()
        ) : (
          <span className="text-xs font-bold mp-mono text-[color:var(--nb-line-strong)]">—</span>
        )}
      </div>
    </div>
  );
}

// ── Moshly Radial Menu (mode switch + quick actions, thumb-reachable) ──────
// Press the orb to fan out options. Either tap an option, or press-drag-release
// in a single gesture (slide finger onto the option and let go).
interface RadialItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

function MoshlyRadialMenu({ tallyMode, items, quick }: {
  tallyMode: boolean; items: RadialItem[];
  /** Small round button sitting on top of the main one while the fan is closed (as in Run) */
  quick?: { label: string; icon: React.ReactNode; onSelect: () => void; disabled?: boolean };
}) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const press = useRef<{ x: number; y: number; wasOpen: boolean; moved: boolean } | null>(null);

  // Close on outside tap
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      // composedPath (not target.contains) — the orb's icon is swapped on open, so the
      // original target may already be detached from the DOM by the time this runs.
      if (wrapRef.current && !e.composedPath().includes(wrapRef.current)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const buzz = () => { try { navigator.vibrate?.(8); } catch { /* noop */ } };

  const itemAt = (x: number, y: number): string | null => {
    let best: string | null = null;
    let bestD = 40; // px hit radius around each option centre
    for (const it of items) {
      const el = itemRefs.current[it.key];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d < bestD) { bestD = d; best = it.key; }
    }
    return best;
  };

  const select = (key: string) => {
    const it = items.find(i => i.key === key);
    setOpen(false);
    setHover(null);
    if (it) { buzz(); it.onSelect(); }
  };

  // Fan from straight up (90°) round to the left, and below it when there are many options — the orb sits bottom-right.
  // Same look as the shared Moshly RadialDial (vendor/RadialDial.css): icon-only bubbles with the
  // label as a chip under each, a disk behind the fan, the button with an icon only.
  const n = items.length;
  const radius = n <= 2 ? 100 : n <= 3 ? 128 : n <= 4 ? 150 : 170;
  // Same radius; the fan opens wider instead (down past the button's left) so that
  // neighbouring bubbles with their label chips (~105px) never touch. Capped at 112° so the
  // lowest one (Tally) stays above the screen edge, a little under the button.
  const gap = 2 * Math.asin(Math.min(1, 105 / (2 * radius))) * 180 / Math.PI;
  const span = n <= 1 ? 0 : Math.min(112, Math.max(90, gap * (n - 1)));
  const pos = (i: number) => {
    const deg = n === 1 ? 135 : 90 + span - (span * i) / (n - 1);
    const rad = (deg * Math.PI) / 180;
    return { x: Math.cos(rad) * radius, y: -Math.sin(rad) * radius };
  };
  const disk = (radius + 56) * 2;
  const fill = (it: RadialItem) => it.active ? 'var(--ring-1)' : it.danger ? 'var(--ring-red)' : 'var(--ring-4)';

  return (
    <div ref={wrapRef} className="radialDial relative flex-shrink-0" data-open={open} style={{ width: 56, height: 56 }}>
      {/* Disk behind the fan */}
      <div aria-hidden className="radialDialBackdrop"
        style={{
          position: 'absolute', width: disk, height: disk, left: '50%', top: '50%',
          transform: 'translate(-50%, -50%)', borderRadius: '50%', pointerEvents: 'none', zIndex: 1,
          background: open ? 'color-mix(in srgb, var(--background) 88%, transparent)' : 'transparent',
          backdropFilter: open ? 'blur(24px)' : 'none', WebkitBackdropFilter: open ? 'blur(24px)' : 'none',
          opacity: open ? 1 : 0, transition: 'opacity 260ms ease',
        }} />

      {/* Fan items: bubble with the icon, label chip under it */}
      {items.map((it, i) => {
        const { x, y } = pos(i);
        const hot = hover === it.key;
        return (
          <div key={it.key}
            style={{
              position: 'absolute', left: '50%', top: '50%', display: 'flex', zIndex: 2,
              transform: open ? `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${hot ? 1.12 : 1})` : 'translate(-50%, -50%) scale(0.25)',
              opacity: open ? 1 : 0,
              pointerEvents: open ? 'auto' : 'none',
              transition: `transform 300ms cubic-bezier(0.34,1.56,0.64,1) ${open ? i * 40 : 0}ms, opacity 200ms ease`,
            }}>
            <button
              ref={el => { itemRefs.current[it.key] = el; }}
              onClick={() => select(it.key)}
              aria-label={it.label}
              aria-pressed={it.active || undefined}
              tabIndex={open ? 0 : -1}
              className="radialDialItem"
              style={{
                ...({ '--ring-fill': fill(it) } as React.CSSProperties),
                width: 44, height: 44, borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: it.active ? 'var(--mp-primary-fill)' : 'var(--card)',
                color: it.active ? 'var(--nb-on)' : it.danger ? 'var(--mp-danger)' : 'var(--mp-accent)',
                border: `1.5px solid ${it.danger ? 'color-mix(in srgb, var(--mp-danger) 45%, transparent)' : 'color-mix(in srgb, var(--mp-accent) 50%, transparent)'}`,
                boxShadow: '0 4px 16px color-mix(in srgb, var(--mp-accent) 22%, transparent)',
              }}>
              {it.icon}
            </button>
            <span className="radialDialLabel" onClick={() => select(it.key)}
              style={{
                position: 'absolute', top: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
                cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 9, fontWeight: 800,
                letterSpacing: '0.1em', textTransform: 'uppercase',
                color: 'var(--foreground)', background: 'var(--card)',
                padding: '2px 7px', borderRadius: 4, border: '1px solid var(--border)',
              }}>
              {it.label}
            </span>
          </div>
        );
      })}

      {quick && !open && (
        <button type="button" onClick={() => { buzz(); quick.onSelect(); }} disabled={quick.disabled}
          aria-label={quick.label} className="mp-dial-quick disabled:opacity-40">
          <span className="mp-dial-quick__dot" aria-hidden="true">{quick.icon}</span>
        </button>
      )}

      {/* Button: the mode's icon, X when open */}
      <button
        aria-label={open ? 'Close menu' : `Mode: ${tallyMode ? 'Tally' : 'Register'} — open menu`}
        aria-expanded={open}
        onPointerDown={e => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY, wasOpen: open, moved: false };
          if (!open) { buzz(); setOpen(true); }
        }}
        onPointerMove={e => {
          const p = press.current;
          if (!p) return;
          if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) p.moved = true;
          if (p.moved) setHover(itemAt(e.clientX, e.clientY));
        }}
        onPointerUp={e => {
          const p = press.current;
          press.current = null;
          if (!p) return;
          if (p.moved) {
            const k = itemAt(e.clientX, e.clientY);
            if (k) select(k); else { setOpen(false); setHover(null); }
          } else if (p.wasOpen) {
            setOpen(false);
          }
        }}
        onPointerCancel={() => { press.current = null; setHover(null); }}
        className="radialDialFab relative select-none touch-none"
        style={{
          width: 56, height: 56, borderRadius: '50%', border: 'none',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--mp-primary-fill)', color: 'var(--nb-on)',
          boxShadow: '0 4px 14px color-mix(in srgb, var(--mp-accent) 32%, transparent)',
          zIndex: 3,
        }}>
        <span style={{ display: 'flex', transition: 'transform 280ms cubic-bezier(0.34,1.56,0.64,1)' }}>
          {open ? <X size={24} /> : tallyMode ? <Zap size={24} /> : <ShoppingBag size={24} />}
        </span>
      </button>
    </div>
  );
}

// ── Session status (collapsible, below the cards) ──────────────────────────
function SessionStatus({ session, showName, onEndSale }: {
  session: SaleSession;
  showName?: string;
  onEndSale: () => void;
}) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem('mp_tallySessionStatusOpen') === '1'; } catch { return false; }
  });
  const toggle = () => setOpen(v => {
    try { localStorage.setItem('mp_tallySessionStatusOpen', v ? '0' : '1'); } catch { /* noop */ }
    return !v;
  });
  const oneoff = session.sessionType === 'oneoff';
  const accent = oneoff ? 'var(--mp-warn)' : 'var(--mp-accent)';
  const started = new Date(session.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const rows: Array<[string, string]> = [
    ['Type', oneoff ? 'One-off sale' : 'Show session'],
    ['Seller', session.repName || '—'],
    ...(oneoff ? [] : [['Show', showName ?? '—'] as [string, string]]),
    ['Started', started],
  ];
  return (
    <div className="mp-tally-session-bar mx-4 mt-5 rounded-2xl overflow-hidden"
      style={{
        background: oneoff ? 'color-mix(in srgb, var(--mp-warn) 6%, transparent)' : 'color-mix(in srgb, var(--mp-accent) 6%, transparent)',
        border: `1px solid ${oneoff ? 'color-mix(in srgb, var(--mp-warn) 20%, transparent)' : 'color-mix(in srgb, var(--mp-accent) 18%, transparent)'}`,
      }}>
      <button onClick={toggle} aria-expanded={open}
        className="w-full h-12 px-4 flex items-center gap-2 text-left">
        <ChevronRight size={16} className="flex-shrink-0 text-[color:var(--nb-muted)] transition-transform"
          style={{ transform: open ? 'rotate(90deg)' : 'none' }} />
        <span className="text-sm font-semibold text-foreground">Session status</span>
        <span className="text-xs font-semibold truncate flex items-center gap-1.5" style={{ color: accent }}>
          · {oneoff && <SpeedRabbit size={13} />}{oneoff ? 'ONEOFF' : 'SESSION'}
        </span>
        <span className="ml-auto flex items-center gap-1.5 flex-shrink-0 px-2.5 py-1 rounded-lg"
          style={{ border: '1px solid color-mix(in srgb, var(--mp-ok) 25%, transparent)' }}>
          <span className="w-1.5 h-1.5 rounded-full bg-[color:var(--mp-ok)] animate-pulse" />
          <span className="text-[10px] font-bold text-[color:var(--mp-ok)]">LIVE</span>
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 animate-fade-in">
          <dl className="space-y-1.5 mb-3">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3">
                <dt className="text-xs text-[color:var(--nb-muted)]">{k}</dt>
                <dd className="text-xs font-semibold text-[color:var(--nb-muted)] truncate">{v}</dd>
              </div>
            ))}
          </dl>
          <button onClick={onEndSale}
            className="w-full h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            style={{ background: 'color-mix(in srgb, var(--mp-danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)', color: 'var(--mp-danger)' }}>
            <StopCircle size={15} /> End sale
          </button>
        </div>
      )}
    </div>
  );
}

// ── List view (alternative to the cards): one row per variant ─────────────
function TallyListRow({ label, roadLeft, qty, tallyMode, low, onPlus, onMinus }: {
  label: string; roadLeft: number; qty: number; tallyMode: boolean; low: boolean;
  onPlus: () => void; onMinus: () => void;
}) {
  const empty = roadLeft <= 0;
  const full = !tallyMode && qty >= roadLeft;
  return (
    <div className="mp-tally-list-row flex items-center gap-2 py-2">
      <span className="flex-1 min-w-0 text-base font-bold text-[color:var(--nb-ink)] truncate">{label}</span>
      {qty > 0 && (
        <span className={cn('mp-mono text-sm font-black px-2 h-7 rounded-md flex items-center', tallyMode ? 'mp-tally-list-sold' : 'mp-tally-list-basket')}
          aria-label={tallyMode ? `${qty} sold` : `${qty} in basket`}>×{qty}</span>
      )}
      <span className={cn('mp-mono text-2xl font-black w-12 text-right', low || empty ? 'text-[color:var(--destructive)]' : 'text-[color:var(--nb-ink)]')}
        aria-label={`${roadLeft} left`}>{roadLeft}</span>
      {qty > 0 && (
        <button type="button" onClick={onMinus} className="mp-step w-11 h-11 rounded-lg flex items-center justify-center"
          aria-label={tallyMode ? `Undo last ${label} sale` : `Remove one ${label} from basket`}>
          {tallyMode ? <RotateCcw size={16} /> : <Minus size={18} />}
        </button>
      )}
      <button type="button" onClick={onPlus} disabled={empty || full}
        className="mp-btn-primary w-12 h-12 rounded-lg flex items-center justify-center disabled:opacity-40"
        aria-label={tallyMode ? `Sell one ${label}` : `Add one ${label} to basket`}>
        <Plus size={22} />
      </button>
    </div>
  );
}

// ── Basket rows (shared by the basket sheet and Confirm Sale) ─────────────
interface BasketItem {
  variantId: string;
  /** Product name, shown small above the variant (omitted when it equals the variant name) */
  productName?: string;
  variantName: string;
  qty: number;
  unitPrice: number;
}

/** Two-line label: product (small, muted) over variant, so long names stay readable */
function BasketItemLabel({ item }: { item: BasketItem }) {
  return (
    <div className="min-w-0 leading-tight">
      {item.productName && (
        <p className="text-[11px] text-[color:var(--nb-muted)] truncate">{item.productName}</p>
      )}
      <p className="text-sm font-semibold text-[color:var(--nb-ink)] truncate">{item.variantName}</p>
    </div>
  );
}

// ── Basket Preview Sheet (Register mode — expand button) ───────────────────
interface BasketPreviewProps {
  items: BasketItem[];
  totalRevenue: number;
  symbol: string;
  onClose: () => void;
  onAdjust: (variantId: string, variantName: string, unitPrice: number, delta: number) => void;
}
function BasketPreview({ items, totalRevenue, symbol, onClose, onAdjust }: BasketPreviewProps) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 70%, transparent)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-t-2xl animate-slide-up pb-24"
        style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-accent) 30%, transparent)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <h3 className="text-sm font-bold text-[color:var(--nb-ink)]">Current Basket</h3>
          <button onClick={onClose}
            aria-label="Close basket"
            className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-[color:var(--nb-muted)]"
            style={{ background: 'rgba(45,48,72,0.5)' }}>
            <ChevronDown size={14} />
          </button>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-[color:var(--nb-muted)] text-center py-6">Basket is empty</p>
        ) : (
          <div className="px-5 space-y-1 max-h-64 overflow-y-auto pb-4">
            {items.map(item => (
              <div key={item.variantId} className="flex items-center justify-between py-2 px-2 rounded-lg"
                style={{ background: 'color-mix(in srgb, var(--nb-paper) 50%, transparent)' }}>
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span className="text-xs font-bold text-[color:var(--mp-accent)] mp-mono w-5 text-center">×{item.qty}</span>
                  <BasketItemLabel item={item} />
                </div>
                <div className="flex items-center gap-1.5 ml-2">
                  <span className="text-sm font-bold text-[color:var(--nb-ink)] mp-mono mr-2">
                    {symbol}{(item.qty * item.unitPrice).toFixed(2)}
                  </span>
                  <button
                    onClick={() => onAdjust(item.variantId, item.variantName, item.unitPrice, -1)}
                    className="mp-step w-11 h-11 rounded-lg flex items-center justify-center">
                    <Minus size={18} />
                  </button>
                  <button
                    onClick={() => onAdjust(item.variantId, item.variantName, item.unitPrice, 1)}
                    className="mp-step w-11 h-11 rounded-lg flex items-center justify-center">
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2 border-t border-[color:var(--nb-line)]">
              <span className="text-sm font-semibold text-[color:var(--nb-muted)]">Total</span>
              <span className="text-base font-black mp-gradient-text mp-mono">{symbol}{totalRevenue.toFixed(2)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Shortfall Modal ────────────────────────────────────────────────────────

interface ShortfallModalProps {
  shortfall: number;
  totalRevenue: number;
  symbol: string;
  requireDiscountReason: boolean;
  allowSellerDebt: boolean;
  requireDebtReason: boolean;
  activeMembers: TeamMember[];
  onDiscount: (reason?: string) => void;
  onSellerDebt: (memberId: string, memberName: string, reason?: string) => void;
  onGoBack: () => void;
  onCancel: () => void;
}

type ShortfallStep = 'main' | 'discount-reason' | 'debt-pick-member' | 'debt-reason';

function ShortfallModal({
  shortfall, totalRevenue, symbol, requireDiscountReason, allowSellerDebt, requireDebtReason,
  activeMembers, onDiscount, onSellerDebt, onGoBack, onCancel,
}: ShortfallModalProps) {
  const [step, setStep] = useState<ShortfallStep>('main');
  const [reason, setReason] = useState('');
  const [pickedMember, setPickedMember] = useState<TeamMember | null>(null);

  function handleDiscountClick() {
    if (requireDiscountReason) { setStep('discount-reason'); }
    else { onDiscount(); }
  }

  function handleDebtClick() {
    if (activeMembers.length === 1) {
      setPickedMember(activeMembers[0]);
      if (requireDebtReason) { setStep('debt-reason'); }
      else { onSellerDebt(activeMembers[0].id, activeMembers[0].name); }
    } else {
      setStep('debt-pick-member');
    }
  }

  function handleMemberPick(m: TeamMember) {
    setPickedMember(m);
    if (requireDebtReason) { setStep('debt-reason'); }
    else { onSellerDebt(m.id, m.name); }
  }

  function handleConfirmDiscount() { onDiscount(reason.trim() || undefined); }
  function handleConfirmDebt() {
    if (!pickedMember) return;
    onSellerDebt(pickedMember.id, pickedMember.name, reason.trim() || undefined);
  }

  function goBack() {
    if (step === 'discount-reason' || step === 'debt-pick-member') setStep('main');
    else if (step === 'debt-reason') setStep(activeMembers.length === 1 ? 'main' : 'debt-pick-member');
    else onGoBack();
  }

  const paidStr = shortfall < totalRevenue ? `${symbol}${(totalRevenue - shortfall).toFixed(2)} paid` : '';

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 92%, transparent)', backdropFilter: 'blur(8px)' }}>
      <div className="mp-register-modal w-full sm:max-w-sm max-h-[100dvh] rounded-t-2xl sm:rounded-2xl animate-slide-up overflow-y-auto overscroll-contain"
        style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)' }}>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div>
            <h2 className="text-base font-black text-[color:var(--mp-danger)]">Cash is not enough!</h2>
            <p className="text-xs text-[color:var(--nb-muted)] mt-0.5">
              <span className="font-bold text-[color:var(--mp-danger)]">{symbol}{shortfall.toFixed(2)} short</span>
              {paidStr && <span> · {paidStr}</span>}
              {' · '}Total {symbol}{totalRevenue.toFixed(2)}
            </p>
          </div>
        </div>

        <div className="px-4 pb-4 space-y-2">
          {/* ── MAIN STEP ── */}
          {step === 'main' && (
            <>
              <button onClick={handleDiscountClick}
                className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-between px-4 transition-all active:scale-[0.98]"
                style={{ background: 'color-mix(in srgb, var(--mp-warn) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 30%, transparent)', color: 'var(--mp-warn)' }}>
                <span>Confirm as Discount</span>
                <span className="text-xs opacity-60">−{symbol}{shortfall.toFixed(2)}</span>
              </button>

              {allowSellerDebt && activeMembers.length > 0 && (
                <button onClick={handleDebtClick}
                  className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-between px-4 transition-all active:scale-[0.98]"
                  style={{ background: 'color-mix(in srgb, var(--mp-danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)', color: 'var(--mp-danger)' }}>
                  <span>Confirm as Seller Debt</span>
                  <span className="text-xs opacity-60">−{symbol}{shortfall.toFixed(2)}</span>
                </button>
              )}

              <button onClick={onGoBack}
                className="w-full py-3 rounded-xl text-sm font-semibold text-[color:var(--nb-muted)] transition-all active:scale-[0.98]"
                style={{ background: 'color-mix(in srgb, var(--nb-ink) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 8%, transparent)' }}>
                Go Back to Cart
              </button>

              <button onClick={onCancel}
                className="w-full h-11 text-sm font-semibold text-[color:var(--mp-danger)] opacity-70 hover:opacity-100 transition-opacity">
                Cancel Sale
              </button>
            </>
          )}

          {/* ── DISCOUNT REASON STEP ── */}
          {step === 'discount-reason' && (
            <>
              <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">State the reason for this discount</p>
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Friend of band, promotion..."
                className="w-full rounded-xl px-3 py-2.5 text-sm text-[color:var(--nb-ink)] resize-none outline-none"
                rows={3}
                style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}
                autoFocus
              />
              <button onClick={handleConfirmDiscount}
                className="w-full py-3 rounded-xl text-sm font-black text-[color:var(--nb-on)] transition-all active:scale-[0.98]"
                style={{ background: 'var(--mp-warn-fill)' }}>
                Confirm Discount
              </button>
              <div className="flex gap-2">
                <button onClick={goBack}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--nb-muted)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--nb-ink) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 8%, transparent)' }}>
                  Go Back
                </button>
                <button onClick={onCancel}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--mp-danger)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--mp-danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
                  Cancel Sale
                </button>
              </div>
            </>
          )}

          {/* ── DEBT MEMBER PICKER ── */}
          {step === 'debt-pick-member' && (
            <>
              <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">Which seller is responsible?</p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {activeMembers.map(m => (
                  <button key={m.id} onClick={() => handleMemberPick(m)}
                    className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-left transition-all active:scale-[0.98]"
                    style={{ background: 'color-mix(in srgb, var(--mp-danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)', color: 'var(--nb-ink)' }}>
                    {m.name}
                    {m.totalDebt && m.totalDebt > 0 ? (
                      <span className="ml-2 text-xs text-[color:var(--mp-danger)]">−{symbol}{m.totalDebt.toFixed(0)} existing debt</span>
                    ) : null}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={goBack}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--nb-muted)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--nb-ink) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 8%, transparent)' }}>
                  Go Back
                </button>
                <button onClick={onCancel}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--mp-danger)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--mp-danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
                  Cancel Sale
                </button>
              </div>
            </>
          )}

          {/* ── DEBT REASON STEP ── */}
          {step === 'debt-reason' && pickedMember && (
            <>
              <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-0.5">
                Reason — debt assigned to <span className="text-[color:var(--mp-danger)]">{pickedMember.name}</span>
              </p>
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Customer had no cash, promised to return..."
                className="w-full rounded-xl px-3 py-2.5 text-sm text-[color:var(--nb-ink)] resize-none outline-none"
                rows={3}
                style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}
                autoFocus
              />
              <button onClick={handleConfirmDebt}
                className="w-full py-3 rounded-xl text-sm font-black text-[color:var(--nb-on)] transition-all active:scale-[0.98]"
                style={{ background: 'var(--mp-danger-fill)' }}>
                Confirm Seller Debt
              </button>
              <div className="flex gap-2">
                <button onClick={goBack}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--nb-muted)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--nb-ink) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 8%, transparent)' }}>
                  Go Back
                </button>
                <button onClick={onCancel}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-[color:var(--mp-danger)] transition-all"
                  style={{ background: 'color-mix(in srgb, var(--mp-danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
                  Cancel Sale
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Register Modal (augmented Confirm Sale + cash drawer + iOS numpad) ─────
const NUMPAD_KEYS = ['7','8','9','4','5','6','1','2','3','00','0','\u232b'] as const;

interface RegisterModalProps {
  items: BasketItem[];
  totalRevenue: number;
  symbol: string;
  requireMoneyInput: boolean;
  onConfirm: (moneyIn: number) => void;
  onCancel: () => void;
  onAdjust: (variantId: string, variantName: string, unitPrice: number, delta: number) => void;
}
function RegisterModal({ items, totalRevenue, symbol, requireMoneyInput, onConfirm, onCancel, onAdjust }: RegisterModalProps) {
  const [moneyIn, setMoneyIn] = useState(0);
  const [numpadOpen, setNumpadOpen] = useState(true);
  const [numpadRaw, setNumpadRaw] = useState('');

  // moneyIn is the running sum from denomination taps + numpad
  const totalUnits = items.reduce((s, i) => s + i.qty, 0);
  const validInput = moneyIn > 0;
  const sufficient = validInput && moneyIn >= totalRevenue;
  const change = validInput ? moneyIn - totalRevenue : null;
  const canComplete = sufficient || !requireMoneyInput;

  function handleDenom(d: number) {
    setMoneyIn(v => Math.min(v + d, 9999));
    setNumpadRaw('');
  }

  function handleNumpad(key: string) {
    if (key === '\u232b') {
      const next = numpadRaw.slice(0, -1);
      setNumpadRaw(next);
      setMoneyIn(parseFloat(next) || 0);
    } else if (key === '00') {
      const next = numpadRaw === '' ? '' : numpadRaw + '00';
      setNumpadRaw(next);
      setMoneyIn(parseFloat(next) || 0);
    } else {
      const next = numpadRaw + key;
      if (parseFloat(next) <= 9999) {
        setNumpadRaw(next);
        setMoneyIn(parseFloat(next) || 0);
      }
    }
  }

  function handleClearMoney() {
    setMoneyIn(0);
    setNumpadRaw('');
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 92%, transparent)', backdropFilter: 'blur(8px)' }}>
      <div className="mp-register-modal w-full sm:max-w-sm max-h-[100dvh] rounded-t-2xl sm:rounded-2xl animate-slide-up overflow-y-auto overscroll-contain"
        style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-accent) 30%, transparent)' }}>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <div className="flex items-center gap-3">
            <CheckCircle2 size={20} className="text-[color:var(--nb-ink)]" />
            <div>
              <h2 className="text-base font-bold text-[color:var(--nb-ink)]">Confirm Sale</h2>
              <p className="text-xs text-[color:var(--nb-muted)]">{totalUnits} items · {symbol}{totalRevenue.toFixed(2)}</p>
            </div>
          </div>
          <button onClick={onCancel} className="mp-step flex items-center gap-1.5 px-4 h-11 rounded-lg text-sm font-bold">
            <X size={13} /> Back
          </button>
        </div>

        {/* Items list with +/- tweaks */}
        <div className="px-4 space-y-0.5 max-h-28 overflow-y-auto mb-1">
          {items.map(item => (
            <div key={item.variantId} className="mp-basket-row flex items-center justify-between py-1.5 px-2 rounded-lg"
              style={{ background: 'color-mix(in srgb, var(--nb-paper) 50%, transparent)' }}>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-xs font-bold text-[color:var(--mp-accent)] mp-mono w-5 text-center">×{item.qty}</span>
                <BasketItemLabel item={item} />
              </div>
              <div className="flex items-center gap-1.5 ml-2 flex-shrink-0">
                <span className="text-sm font-bold text-[color:var(--nb-ink)] mp-mono mr-1">
                  {symbol}{(item.qty * item.unitPrice).toFixed(2)}
                </span>
                <button
                  onClick={() => onAdjust(item.variantId, item.variantName, item.unitPrice, -1)}
                  className="mp-step w-11 h-11 rounded-lg flex items-center justify-center">
                  <Minus size={18} />
                </button>
                <button
                  onClick={() => onAdjust(item.variantId, item.variantName, item.unitPrice, 1)}
                  className="mp-step w-11 h-11 rounded-lg flex items-center justify-center">
                  <Plus size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Total row */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-b border-[color:var(--nb-line)]">
          <span className="text-sm font-semibold text-[color:var(--nb-muted)]">Total</span>
          <span className="text-xl font-black mp-gradient-text mp-mono">{symbol}{totalRevenue.toFixed(2)}</span>
        </div>

        {/* Money received */}
        <div className="px-4 pt-2 pb-1">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">Money Received</p>
            {moneyIn > 0 && (
              <button onClick={handleClearMoney}
                className="h-11 -my-3 px-3 text-xs font-semibold text-[color:var(--mp-danger)] hover:text-[color:var(--mp-danger)] transition-colors">
                Clear
              </button>
            )}
          </div>
          <div className="mp-money-input flex items-center gap-1 px-3 py-2 rounded-2xl mb-1.5"
            style={{
              background: 'var(--nb-paper)',
              border: `1px solid ${validInput && sufficient ? 'color-mix(in srgb, var(--mp-ok) 40%, transparent)' : validInput && !sufficient ? 'color-mix(in srgb, var(--mp-danger) 40%, transparent)' : 'var(--nb-line-strong)'}`,
            }}>
            <span className="text-sm font-bold text-[color:var(--nb-muted)]">{symbol}</span>
            <span className="text-xl font-black text-[color:var(--nb-ink)] mp-mono flex-1">
              {moneyIn === 0 ? <span className="text-[color:var(--nb-line-strong)]">0</span> : moneyIn.toFixed(2)}
            </span>
          </div>

          {/* Euro denomination quick-add buttons */}
          <div className="flex gap-1 mb-1.5">
            {EURO_DENOMS.map(d => (
              <button key={d}
                onClick={() => handleDenom(d)}
                className="mp-denom-btn flex-1 min-w-0 h-11 rounded-full text-xs font-bold transition-all active:scale-95"
                style={{
                  background: 'var(--nb-card)',
                  border: '1px solid var(--nb-line-strong)',
                  color: 'var(--nb-muted)',
                }}>
                {symbol}{d}
              </button>
            ))}
          </div>
        </div>

        {/* Change display */}
        <div className="mx-4 mb-2 flex items-center justify-between py-2 rounded-2xl px-4"
          style={{
            background: change === null ? 'rgba(45,48,72,0.4)' : sufficient ? 'color-mix(in srgb, var(--mp-ok) 8%, transparent)' : 'color-mix(in srgb, var(--mp-danger) 8%, transparent)',
            border: `1px solid ${change === null ? 'var(--nb-line-strong)' : sufficient ? 'color-mix(in srgb, var(--mp-ok) 25%, transparent)' : 'color-mix(in srgb, var(--mp-danger) 25%, transparent)'}`,
          }}>
          <span className="text-xs font-semibold"
            style={{ color: change === null ? 'var(--nb-muted)' : sufficient ? 'var(--mp-ok)' : 'var(--mp-danger)' }}>
            {change === null ? 'Change' : sufficient ? 'Change' : 'Short'}
          </span>
          <span className="text-lg font-black mp-mono"
            style={{ color: change === null ? 'var(--nb-line-strong)' : sufficient ? 'var(--mp-ok)' : 'var(--mp-danger)' }}>
            {change === null ? '—' : sufficient ? `${symbol}${change.toFixed(2)}` : `-${symbol}${Math.abs(change).toFixed(2)}`}
          </span>
        </div>

        {/* Complete Sale button */}
        <div className="px-4 mb-2">
          <button
            onClick={() => onConfirm(moneyIn)}
            disabled={!canComplete}
            className="w-full py-3 rounded-2xl text-sm font-black text-[color:var(--nb-on)] flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            style={canComplete
              ? { background: 'var(--mp-ok-fill)', boxShadow: '0 0 20px color-mix(in srgb, var(--mp-ok) 30%, transparent)' }
              : { background: 'var(--nb-card)', opacity: 0.35 }}>
            <CheckCircle2 size={15} /> Complete Sale
          </button>
        </div>

        {/* Numpad toggle */}
        <button
          onClick={() => setNumpadOpen(v => !v)}
          className="w-full flex items-center justify-center gap-1.5 h-11 text-xs font-semibold text-[color:var(--nb-muted)] hover:text-[color:var(--nb-muted)] transition-colors border-t border-[color:var(--nb-line)]">
          {numpadOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          {numpadOpen ? 'Hide Numpad' : 'Show Numpad'}
        </button>

        {/* iOS-style numpad */}
        {numpadOpen && (
          <div className="grid grid-cols-3 gap-1.5 px-4 pb-3 pt-2">
            {NUMPAD_KEYS.map(key => (
              <button
                key={key}
                onClick={() => handleNumpad(key)}
                className={cn(
                  'mp-numpad-key flex items-center justify-center h-11 rounded-2xl text-base font-bold transition-all active:scale-90',
                  key === '\u232b' ? 'text-[color:var(--mp-danger)] mp-numpad-key--delete' : 'text-[color:var(--nb-ink)]'
                )}
                style={{
                  background: key === '\u232b' ? 'color-mix(in srgb, var(--mp-danger) 12%, transparent)' : 'var(--nb-card)',
                  border: `1px solid ${key === '\u232b' ? 'color-mix(in srgb, var(--mp-danger) 25%, transparent)' : 'var(--nb-line-strong)'}`,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                }}>
                {key === '\u232b' ? <Delete size={18} /> : key}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Screen ────────────────────────────────────────────────────────────
export default function TallyCounter() {
  const [, navigate] = useLocation();
  const { state, dispatch, confirmSale, voidLastSale, voidSale, restoreVoidedSale, recordSellerDebt, getVariantStockStatus, getTallyTotal, transferStock } = useMerchPad();
  const { products, activeSession, tally, settings, teamMembers, shows } = state;
  const currency = settings.currency ?? 'EUR';
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';
  const allowMidSaleRestock = settings.allowMidSaleRestock ?? false;
  // Cards (default) or a compact list, remembered on this device
  const [tallyView, setTallyView] = useState<'cards' | 'list'>(() => {
    try { return localStorage.getItem('mp_tallyView') === 'list' ? 'list' : 'cards'; } catch { return 'cards'; }
  });
  function chooseTallyView(v: 'cards' | 'list') {
    setTallyView(v);
    try { localStorage.setItem('mp_tallyView', v); } catch { /* ignore */ }
  }
  const stickyBarTally = settings.stickyBarTally ?? true;
  const stickyBarRegister = settings.stickyBarRegister ?? true;
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showShortfallModal, setShowShortfallModal] = useState(false);
  const [pendingMoneyIn, setPendingMoneyIn] = useState(0);
  const [showBasketPreview, setShowBasketPreview] = useState(false);
  const [filterCategory, setFilterCategory] = useState<string>(
    () => localStorage.getItem('mp_tallyFilterCategory') ?? 'all'
  );

  const [justConfirmed, setJustConfirmed] = useState(false);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [showSwitchConfirm, setShowSwitchConfirm] = useState(false);

  // TALLY = instant-confirm mode (default), REGISTER = cash drawer modal mode
  const [mode, setMode] = useState<'tally' | 'register'>(
    () => localStorage.getItem('mp_tallyMode') === 'register' ? 'register' : 'tally'
  );
  const tallyMode = mode === 'tally';
  const switchMode = (next: 'tally' | 'register') => {
    setMode(next);
    try { localStorage.setItem('mp_tallyMode', next); } catch { /* noop */ }
  };

  const registerModeTipKey = `mp_hideRegModeTip_${activeSession?.repName ?? 'default'}`;
  const [hideRegisterModeTip, setHideRegisterModeTip] = useState(
    () => localStorage.getItem(registerModeTipKey) === '1'
  );

  // Tracks in-flight instant-sell debits to prevent oversell during rapid taps (state is stale until dispatch settles)
  const inFlightDebits = useRef<Record<string, number>>({});

  // Cumulative session-sold counts — persists across individual sales, resets only at session close
  const [sessionSold, setSessionSold] = useState<Record<string, number>>({});
  // What those sales added up to, at the price each one was sold for
  const [sessionTotalRevenue, setSessionTotalRevenue] = useState(0);

  // Restore sessionSold from database on mount or session change
  useEffect(() => {
    if (!activeSession) {
      setSessionSold({});
      setSessionTotalRevenue(0);
      return;
    }
    let cancelled = false;
    const sessionId = activeSession.id;
    async function loadSessionTotals() {
      const db = await getDB();
      const batches = await db.getAllFromIndex('tallyBatches', 'by-session', sessionId);
      if (cancelled) return; // session changed while loading — don't overwrite with stale totals
      const totals: Record<string, number> = {};
      batches.forEach(batch => {
        if (batch.status === 'voided') return;
        batch.items.forEach(item => {
          totals[item.variantId] = (totals[item.variantId] ?? 0) + item.qty;
        });
      });
      setSessionSold(totals);
      setSessionTotalRevenue(batches.reduce((sum, b) => b.status === 'voided' ? sum : sum + b.totalPrice, 0));
    }
    loadSessionTotals();
    return () => { cancelled = true; };
  }, [activeSession?.id]);

  // Reset sessionSold when the active session changes (new session started)
  const prevSessionId = useRef<string | null>(null);
  useEffect(() => {
    const currentId = activeSession?.id ?? null;
    if (currentId !== prevSessionId.current) {
      prevSessionId.current = currentId;
      // loadSessionTotals above handles the update
    }
  }, [activeSession?.id]);

  // ── Undo stack (menu Undo) ────────────────────────────────────────────
  // Every confirmed sale and every card undo is pushed here; the menu Undo pops the
  // most recent one and reverses it (sale → void it, card undo → restore the sale).
  // Device-local, kept in IndexedDB per project + session so it survives a reload.
  const undoStack = useRef<UndoEntry[]>([]);
  const undoStackKey = activeSession ? `undoStack:${activeSession.id}` : null;
  useEffect(() => {
    if (!activeSession || !undoStackKey) { undoStack.current = []; return; }
    let cancelled = false;
    const sessionId = activeSession.id;
    getSetting<UndoEntry[]>(activeSession.projectId, undoStackKey, []).then(saved => {
      if (cancelled) return;
      // Keep anything pushed while loading (same session) on top of what was saved
      undoStack.current = [...saved, ...undoStack.current.filter(e => e.sessionId === sessionId)];
    });
    return () => { cancelled = true; };
  }, [activeSession?.id]);

  const persistUndoStack = useCallback(() => {
    if (!activeSession || !undoStackKey) return;
    undoStack.current = undoStack.current.slice(-UNDO_STACK_LIMIT);
    setSetting(activeSession.projectId, undoStackKey, undoStack.current).catch(() => { /* best effort */ });
  }, [activeSession, undoStackKey]);

  const pushUndo = useCallback((kind: UndoEntry['kind'], batchId: string) => {
    if (!activeSession) return;
    undoStack.current = [...undoStack.current, { kind, batchId, sessionId: activeSession.id }];
    persistUndoStack();
  }, [activeSession, persistUndoStack]);

  const activeProducts = products.filter(p => p.status !== 'suspended');
  const categories = ['all', ...projectTags(activeProducts)];
  // A saved tag filter that no longer exists falls back to All
  const activeTag = categories.includes(filterCategory) ? filterCategory : 'all';
  const filteredProductGroups = activeTag === 'all'
    ? activeProducts
    : activeProducts.filter(p => (p.tags ?? []).includes(activeTag));

  const { units: totalUnits, revenue: totalRevenue } = getTallyTotal();
  const hasItems = totalUnits > 0;

  // Session cumulative totals (Tally mode) — sum across all confirmed sales this session
  const sessionTotalUnits = Object.values(sessionSold).reduce((s, n) => s + n, 0);

  // Basket items for modals / preview. Rows show the product above the variant so that
  // e.g. Tee "M" and Hoodie "M" are distinguishable (stored variantName is unchanged).
  const basketItems: BasketItem[] = Object.values(tally.items)
    .filter(i => i.qty > 0)
    .map(i => {
      const productName = state.products.find(p => p.variants.some(v => v.id === i.variantId))?.name;
      return {
        variantId: i.variantId,
        productName: productName && productName !== i.variantName ? productName : undefined,
        variantName: i.variantName, qty: i.qty, unitPrice: i.unitPrice,
      };
    });

  // Register mode: the basket may never hold more units than are left in road stock
  const basketHasRoom = useCallback((variantId: string, variantName: string) => {
    const v = state.products.flatMap(p => p.variants).find(vv => vv.id === variantId);
    const road = v ? (v.roadStock ?? v.currentStock) : 0;
    if ((tally.items[variantId]?.qty ?? 0) < road) return true;
    toast.error(road > 0 ? `${variantName} — only ${road} left` : `${variantName} — no stock left!`, { duration: 2000 });
    return false;
  }, [state.products, tally.items]);

  // Adjust basket qty (used in both preview and modal)
  const handleAdjust = useCallback((variantId: string, variantName: string, unitPrice: number, delta: number) => {
    if (delta > 0) {
      if (!basketHasRoom(variantId, variantName)) return;
      dispatch({ type: 'TALLY_INCREMENT', payload: { variantId, variantName, unitPrice } });
    } else {
      dispatch({ type: 'TALLY_DECREMENT', payload: { variantId, variantName } });
    }
  }, [dispatch, basketHasRoom]);

  // A second tap on Complete Sale while the first is being saved must not sell the basket again
  const savingSale = useRef(false);
  const finishSale = useCallback(async (
    moneyIn: number,
    opts?: Parameters<typeof confirmSale>[0]
  ): Promise<TallyBatch | null> => {
    if (savingSale.current) return null;
    savingSale.current = true;
    // Released a moment later: by then the basket is empty on screen and the sheet is closed
    const release = () => setTimeout(() => { savingSale.current = false; }, 300);
    const snapshot = Object.values(tally.items).filter(i => i.qty > 0);
    const batch = await confirmSale(opts).finally(release);
    if (batch) {
      pushUndo('sale', batch.id);
      setSessionSold(prev => {
        const next = { ...prev };
        snapshot.forEach(item => { next[item.variantId] = (next[item.variantId] ?? 0) + item.qty; });
        return next;
      });
      setSessionTotalRevenue(total => total + batch.totalPrice);
      dispatch({ type: 'TALLY_CLEAR' });
      const change = moneyIn > 0 ? moneyIn - batch.totalPrice : 0;
      setShowRegisterModal(false);
      setShowShortfallModal(false);
      setJustConfirmed(true);
      toast.success(
        opts?.shortfallType === 'discount'
          ? `Discount applied · ${symbol}${batch.totalPrice.toFixed(2)}`
          : opts?.shortfallType === 'seller_debt'
          ? `Seller debt recorded · ${symbol}${(opts.shortfallAmount ?? 0).toFixed(2)} owed`
          : moneyIn > 0
          ? `Sale complete! ${symbol}${batch.totalPrice.toFixed(2)} · Change: ${symbol}${change.toFixed(2)}`
          : `Sale confirmed! ${batch.totalItems} items · ${symbol}${batch.totalPrice.toFixed(2)}`,
        { duration: 4000 }
      );
      setTimeout(() => setJustConfirmed(false), 2000);
    }
    return batch;
  }, [confirmSale, tally.items, dispatch, symbol, pushUndo]);

  // Register confirm (with cash amount)
  const requireMoneyInput = settings.requireMoneyInput ?? false;
  const handleRegisterConfirm = useCallback(async (moneyIn: number) => {
    // No cash entered and cash entry is optional → record as paid in full.
    // Only an amount actually typed in and below the total counts as a shortfall.
    if (moneyIn === 0 && !requireMoneyInput) {
      await finishSale(0);
      return;
    }
    if (moneyIn < totalRevenue) {
      setPendingMoneyIn(moneyIn);
      setShowShortfallModal(true);
      return;
    }
    await finishSale(moneyIn);
  }, [finishSale, totalRevenue, requireMoneyInput]);

  const handleShortfallDiscount = useCallback(async (reason?: string) => {
    const shortfall = totalRevenue - pendingMoneyIn;
    await finishSale(pendingMoneyIn, { shortfallType: 'discount', shortfallAmount: shortfall, shortfallReason: reason });
  }, [finishSale, totalRevenue, pendingMoneyIn]);

  const handleShortfallDebt = useCallback(async (memberId: string, memberName: string, reason?: string) => {
    const shortfall = totalRevenue - pendingMoneyIn;
    const sale = await finishSale(pendingMoneyIn, { shortfallType: 'seller_debt', shortfallAmount: shortfall, shortfallReason: reason, shortfallMemberId: memberId });
    if (!sale) return;
    await recordSellerDebt(memberId, shortfall);
    toast(`${memberName} owes ${symbol}${shortfall.toFixed(2)}`, { duration: 3000 });
  }, [finishSale, recordSellerDebt, totalRevenue, pendingMoneyIn, symbol]);

  // Instant sell (Tally mode — single variant, qty=1, immediate confirm)
  const handleInstantSell = useCallback(async (variantId: string, variantName: string, unitPrice: number) => {
    const liveVariantCheck = state.products.flatMap(p => p.variants).find(v => v.id === variantId);
    const snapshotStock = liveVariantCheck?.roadStock ?? liveVariantCheck?.currentStock ?? 0;
    // Subtract in-flight debits so rapid taps can't bypass the stock guard before state settles
    const effectiveStock = snapshotStock - (inFlightDebits.current[variantId] ?? 0);

    if (!liveVariantCheck || effectiveStock <= 0) {
      toast.error(`${variantName} — no stock left!`, { duration: 2000 });
      return;
    }

    // Reserve synchronously before the async confirmSale so the next tap sees reduced effective stock
    inFlightDebits.current[variantId] = (inFlightDebits.current[variantId] ?? 0) + 1;

    const instantTally = {
      items: { [variantId]: { variantId, variantName, qty: 1, unitPrice } },
      history: [],
    };

    setSessionSold(prev => ({ ...prev, [variantId]: (prev[variantId] ?? 0) + 1 }));
    setSessionTotalRevenue(total => total + unitPrice);

    const batch = await confirmSale({ tallyOverride: instantTally });
    inFlightDebits.current[variantId] = Math.max(0, (inFlightDebits.current[variantId] ?? 0) - 1);

    if (batch) {
      pushUndo('sale', batch.id);
      dispatch({ type: 'TALLY_REMOVE_VARIANT', payload: { variantId } });
      setJustConfirmed(true);
      toast.success(`${variantName} · ${symbol}${unitPrice.toFixed(2)}`, { duration: 1500 });
      setTimeout(() => setJustConfirmed(false), 1500);
    } else {
      setSessionSold(prev => {
        const next = { ...prev };
        if (next[variantId] > 0) {
          next[variantId] -= 1;
          if (next[variantId] === 0) delete next[variantId];
        }
        return next;
      });
      setSessionTotalRevenue(total => total - unitPrice);
      toast.error(`Failed to record sale: no active session found.`, { duration: 3000 });
    }
  }, [dispatch, confirmSale, state.products, symbol, pushUndo]);

  // Keep the per-card session counters in step with sales that are voided / restored
  const applySoldDelta = useCallback((batch: TallyBatch, sign: 1 | -1) => {
    setSessionSold(prev => {
      const next = { ...prev };
      batch.items.forEach(i => {
        const n = (next[i.variantId] ?? 0) + sign * i.qty;
        if (n > 0) next[i.variantId] = n; else delete next[i.variantId];
      });
      return next;
    });
    setSessionTotalRevenue(total => total + sign * batch.totalPrice);
  }, []);

  // "Undone: …" toast with a Redo action that brings the sale back
  const saleLabel = useCallback((batch: TallyBatch) => batch.items.map(i => {
    const product = state.products.find(p => p.variants.some(v => v.id === i.variantId))?.name;
    return `${product && product !== i.variantName ? `${product} · ` : ''}${i.variantName} ×${i.qty}`;
  }).join(', '), [state.products]);

  const announceVoided = useCallback((voided: TallyBatch) => {
    const label = saleLabel(voided);
    toast.success(`Undone: ${label} · ${symbol}${voided.totalPrice.toFixed(2)}`, {
      duration: 6000,
      action: {
        label: 'Redo',
        onClick: async () => {
          const back = await restoreVoidedSale(voided.id);
          if (!back) return;
          pushUndo('sale', back.id);
          applySoldDelta(back, 1);
          toast.success(`Redone: ${label}`, { duration: 2000 });
        },
      },
    });
  }, [saleLabel, symbol, restoreVoidedSale, applySoldDelta, pushUndo]);

  // Card undo (Tally mode): void the latest sale of this variant in the session.
  // Sales that also hold other items, or that carry a discount / seller debt, are left
  // alone — splitting them would change what was paid or owed; the menu Undo voids them whole.
  const handleCardUndo = useCallback(async (variantId: string, variantName: string) => {
    if (!activeSession) return;
    const db = await getDB();
    const sessionBatches = await db.getAllFromIndex('tallyBatches', 'by-session', activeSession.id);
    const latest = sessionBatches
      .filter(b => b.status !== 'voided' && b.items.some(i => i.variantId === variantId))
      .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0];
    if (!latest) {
      toast('Nothing to undo', { duration: 1500 });
      return;
    }
    if (latest.items.length > 1 || latest.shortfallType) {
      toast.error(`${variantName}: last sale has other items or a discount/debt — use Undo in the menu to void it whole`, { duration: 4000 });
      return;
    }
    const voided = await voidSale(latest.id);
    if (!voided) return;
    pushUndo('void', voided.id);
    applySoldDelta(voided, -1);
    announceVoided(voided);
  }, [activeSession, voidSale, applySoldDelta, announceVoided, pushUndo]);

  // Undo (radial menu): in Register mode with a basket, undo the last basket tap.
  // Otherwise reverse the most recent action on the undo stack — a sale is voided, a
  // card undo is reversed by restoring that sale. Entries that no longer match the
  // sale's status (e.g. changed elsewhere) are skipped. Empty stack: fall back to
  // voiding the session's latest sale (sales made before the stack existed).
  const handleUndo = useCallback(async () => {
    if (!tallyMode && hasItems) {
      dispatch({ type: 'TALLY_UNDO_LAST' });
      return;
    }
    const db = await getDB();
    while (undoStack.current.length > 0) {
      const entry = undoStack.current[undoStack.current.length - 1];
      undoStack.current = undoStack.current.slice(0, -1);
      persistUndoStack();
      const batch = await db.get('tallyBatches', entry.batchId);
      if (!batch) continue;
      if (entry.kind === 'sale' && batch.status !== 'voided') {
        const voided = await voidSale(batch.id);
        if (!voided) continue;
        applySoldDelta(voided, -1);
        announceVoided(voided);
        return;
      }
      if (entry.kind === 'void' && batch.status === 'voided') {
        const back = await restoreVoidedSale(batch.id);
        if (!back) continue;
        applySoldDelta(back, 1);
        const label = saleLabel(back);
        toast.success(`Undo reversed: ${label} sold again · ${symbol}${back.totalPrice.toFixed(2)}`, {
          duration: 6000,
          action: {
            label: 'Redo',
            onClick: async () => {
              const again = await voidSale(back.id);
              if (!again) return;
              pushUndo('void', again.id);
              applySoldDelta(again, -1);
              toast.success(`Redone: ${label} undone`, { duration: 2000 });
            },
          },
        });
        return;
      }
    }
    const voided = await voidLastSale();
    if (!voided) {
      toast('Nothing to undo', { duration: 1500 });
      return;
    }
    applySoldDelta(voided, -1);
    announceVoided(voided);
  }, [tallyMode, hasItems, dispatch, persistUndoStack, voidSale, restoreVoidedSale,
      voidLastSale, applySoldDelta, announceVoided, saleLabel, symbol, pushUndo]);

  // Mid-sale restock: pull units from warehouse into road stock
  const handleRestock = useCallback(async (variantId: string, productId: string, variantName: string, qty: number) => {
    await transferStock(variantId, productId, variantName, 'to_road', qty, 'Restock during sale');
    toast.success(`Restocked ${qty} × ${variantName} from warehouse`, { duration: 2500 });
  }, [transferStock]);

  function handleConfirmButton() {
    if (!hasItems) return;
    setShowRegisterModal(true);
  }

  if (!activeSession) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 px-6 pt-[100px]">
        <div className="w-16 h-16 rounded-2xl flex items-center justify-center"
          style={{ background: 'color-mix(in srgb, var(--mp-accent) 12%, transparent)' }}>
          <Zap size={28} className="text-[color:var(--mp-accent)]" />
        </div>
        <div className="text-center">
          <h2 className="text-lg font-black text-[color:var(--nb-ink)] mb-1">No Active Session</h2>
          <p className="text-sm text-[color:var(--nb-muted)]">Start a sale session from Merch Office to begin tallying.</p>
        </div>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-3 rounded-xl text-sm font-bold text-[color:var(--nb-on)]"
          style={{ background: 'var(--mp-primary-fill)' }}>
          Go to Merch Office
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full">
      {/* Register → Tally with items in the basket: clear it or stay */}
      {showSwitchConfirm && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'color-mix(in srgb, var(--nb-paper) 92%, transparent)', backdropFilter: 'blur(8px)' }}
          onClick={() => setShowSwitchConfirm(false)}>
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl animate-slide-up p-5"
            style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-accent) 30%, transparent)' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: 'color-mix(in srgb, var(--mp-accent) 12%, transparent)' }}>
                <ShoppingCart size={20} className="text-[color:var(--mp-accent)]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[color:var(--nb-ink)]">Basket not confirmed</h2>
                <p className="text-xs text-[color:var(--nb-muted)]">{totalUnits} {totalUnits === 1 ? 'item' : 'items'} · {symbol}{totalRevenue.toFixed(2)}</p>
              </div>
            </div>
            <p className="text-sm text-[color:var(--nb-muted)] mb-4">
              Tally mode sells each tap instantly, so the basket can't come along. Confirm it in Register first, or clear it and switch.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setShowSwitchConfirm(false)}
                className="flex-[2] h-12 rounded-xl text-sm font-black text-[color:var(--nb-on)] mp-btn-primary">
                Stay in Register
              </button>
              <button onClick={() => { dispatch({ type: 'TALLY_CLEAR' }); setShowSwitchConfirm(false); switchMode('tally'); }}
                className="flex-1 h-12 rounded-xl text-sm font-semibold"
                style={{ border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)', color: 'var(--mp-danger)' }}>
                Clear & switch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stop Sale confirmation modal */}
      {showStopConfirm && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'color-mix(in srgb, var(--nb-paper) 92%, transparent)', backdropFilter: 'blur(8px)' }}>
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl animate-slide-up"
            style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)' }}>
            <div className="p-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                  style={{ background: 'color-mix(in srgb, var(--mp-danger) 12%, transparent)' }}>
                  <StopCircle size={20} className="text-[color:var(--mp-danger)]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[color:var(--nb-ink)]">Stop Sale?</h2>
                  <p className="text-xs text-[color:var(--nb-muted)]">You'll review the session before archiving</p>
                </div>
              </div>
              <p className="text-sm text-[color:var(--nb-muted)] mb-4">
                This will take you to the Archive screen where you can review all sales and confirm the session end.
              </p>
            </div>
            <div className="flex gap-2 px-5 pb-5">
              <button onClick={() => setShowStopConfirm(false)}
                className="flex-1 py-3 rounded-xl text-sm font-semibold text-[color:var(--nb-muted)]"
                style={{ border: '1px solid var(--nb-line-strong)' }}>Keep Selling</button>
              <button onClick={() => { setShowStopConfirm(false); navigate('/end-sale'); }}
                className="flex-[2] py-3 rounded-xl text-sm font-black text-[color:var(--nb-on)] flex items-center justify-center gap-2"
                style={{ background: 'var(--mp-danger-fill)' }}>
                <Archive size={15} /> Review & Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mode indicator banner */}
      {tallyMode ? (
        <div className="mp-tally-mode-banner mx-4 mt-2 px-3 py-2 rounded-xl flex items-center gap-2 animate-fade-in"
          style={{ background: 'color-mix(in srgb, var(--mp-accent) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-accent) 15%, transparent)' }}>
          <Zap size={12} className="text-[color:var(--mp-accent)] flex-shrink-0" />
          <span className="text-xs text-[color:var(--mp-accent)] font-semibold">Tally Mode</span>
          <span className="text-xs text-[color:var(--nb-muted)]">— tap + to instantly record each sale</span>
        </div>
      ) : !hideRegisterModeTip ? (
        <div className="mp-tally-mode-banner mx-4 mt-2 px-3 py-2 rounded-xl flex items-center gap-2 animate-fade-in"
          style={{ background: 'color-mix(in srgb, var(--mp-ok) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-ok) 20%, transparent)' }}>
          <ShoppingBag size={12} className="text-[color:var(--mp-ok)] flex-shrink-0" />
          <span className="text-xs text-[color:var(--mp-ok)] font-semibold">Register Mode</span>
          <span className="text-xs text-[color:var(--nb-muted)] flex-1">— build basket, then confirm with cash drawer</span>
          <button
            onClick={() => { localStorage.setItem(registerModeTipKey, '1'); setHideRegisterModeTip(true); }}
            aria-label="Don't show again"
            title="Don't show again"
            className="flex items-center justify-center w-11 h-11 -my-2 -mr-2 rounded-lg text-[color:var(--nb-muted)] hover:text-[color:var(--nb-muted)] flex-shrink-0 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
      ) : null}

      {/* Tag filter + Cards / List switch */}
      <div className="flex items-center gap-2 pr-4">
      <div className="flex-1 min-w-0">
      {categories.length > 1 && (
        <div className="flex gap-2 px-4 py-3 overflow-x-auto scrollbar-none">
          {categories.map(cat => (
            <button key={cat} onClick={() => { setFilterCategory(cat); localStorage.setItem('mp_tallyFilterCategory', cat); }}
              className={cn('mp-tally-cat-pill flex-shrink-0 h-11 px-4 rounded-full text-xs font-semibold transition-all',
                activeTag === cat ? 'mp-tally-cat-pill--active text-[color:var(--nb-on)]' : 'text-[color:var(--nb-muted)] hover:text-[color:var(--nb-muted)]'
              )}
              style={activeTag === cat
                ? { background: 'var(--mp-primary-fill)' }
                : { background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}>
              {cat === 'all' ? 'All' : cat}
            </button>
          ))}
        </div>
      )}
      </div>
      <div className="flex flex-shrink-0 gap-1 py-3" role="group" aria-label="View">
        <button type="button" onClick={() => chooseTallyView('cards')} aria-pressed={tallyView === 'cards'} aria-label="Cards"
          className={cn('mp-chip w-11 h-11 rounded-lg flex items-center justify-center', tallyView === 'cards' && 'is-on')}><LayoutGrid size={18} /></button>
        <button type="button" onClick={() => chooseTallyView('list')} aria-pressed={tallyView === 'list'} aria-label="List"
          className={cn('mp-chip w-11 h-11 rounded-lg flex items-center justify-center', tallyView === 'list' && 'is-on')}><List size={18} /></button>
      </div>
      </div>

      {/* Tally grid — grouped by product */}
      <div className="px-4 space-y-5">
        {filteredProductGroups.map(product => {
          const variantCount = product.variants.length;
          const totalRoadStock = product.variants.reduce((s, v) => s + (v.roadStock ?? v.currentStock), 0);
          if (tallyView === 'list') {
            const prices = Array.from(new Set(product.variants.map(v => v.price)));
            return (
              <div key={product.id} className="mp-card px-3 pt-3 pb-1">
                <div className="flex items-baseline gap-2">
                  <p className="flex-1 min-w-0 text-lg font-black text-[color:var(--nb-ink)] truncate">{product.name}</p>
                  <span className="text-sm font-bold text-[color:var(--nb-muted)] mp-mono">{prices.length === 1 ? `${symbol}${prices[0]}` : ''}</span>
                </div>
                {product.variants.map(variant => {
                  const liveVariant = products.flatMap(p => p.variants).find(v => v.id === variant.id) ?? variant;
                  const roadLeft = liveVariant.roadStock ?? liveVariant.currentStock;
                  const status = getVariantStockStatus(variant);
                  const label = resolveIdentityLabel(variant) + (prices.length > 1 ? ` · ${symbol}${variant.price}` : '');
                  return (
                    <TallyListRow key={variant.id} label={label} roadLeft={roadLeft}
                      qty={tallyMode ? (sessionSold[variant.id] ?? 0) : (tally.items[variant.id]?.qty ?? 0)}
                      tallyMode={tallyMode} low={status === 'low' || status === 'empty'}
                      onPlus={() => tallyMode ? handleInstantSell(variant.id, variant.name, variant.price) : handleAdjust(variant.id, variant.name, variant.price, 1)}
                      onMinus={() => tallyMode ? handleCardUndo(variant.id, variant.name) : dispatch({ type: 'TALLY_DECREMENT', payload: { variantId: variant.id, variantName: variant.name } })} />
                  );
                })}
              </div>
            );
          }
          return (
            <div key={product.id}>
              {/* Product group header */}
              <div className="flex items-center gap-2 mb-2.5 px-0.5">
                <p className="text-[17px] font-bold text-foreground uppercase tracking-wider leading-none truncate flex-1">
                  {product.name}
                </p>
                {(product.tags?.length ?? 0) > 0 && (
                  <span className="text-[10px] text-muted-foreground truncate max-w-[40%]">· {product.tags!.join(', ')}</span>
                )}
                <span className="text-[10px] text-muted-foreground flex-shrink-0 ml-1">
                  {totalRoadStock} left
                </span>
              </div>
              {/* Variant cards — 1-col for single variants, 2-col otherwise */}
              <div className={cn(
                'grid gap-2.5',
                variantCount === 1 ? 'grid-cols-1' : 'grid-cols-2'
              )}>
                {product.variants.map(variant => {
                  const stockStatus = getVariantStockStatus(variant);
                  const basketQty = tally.items[variant.id]?.qty ?? 0;
                  const liveVariant = products.flatMap(p => p.variants).find(v => v.id === variant.id) ?? variant;
                  return (
                    <TallyCard
                      key={variant.id}
                      variant={liveVariant}
                      subtitle={product.subtitle}
                      liveStock={liveVariant.currentStock}
                      sessionSoldQty={sessionSold[variant.id] ?? 0}
                      basketQty={basketQty}
                      stockStatus={stockStatus}
                      tallyMode={tallyMode}
                      effectivelyEmpty={(variant.roadStock ?? liveVariant.currentStock) <= 0}
                      onIncrement={() => handleAdjust(variant.id, variant.name, variant.price, 1)}
                      onDecrement={() => dispatch({ type: 'TALLY_DECREMENT', payload: { variantId: variant.id, variantName: variant.name } })}
                      onUndo={() => handleCardUndo(variant.id, variant.name)}
                      onInstantSell={() => handleInstantSell(variant.id, variant.name, variant.price)}
                      allowMidSaleRestock={allowMidSaleRestock}
                      onRestock={(qty) => handleRestock(variant.id, product.id, variant.name, qty)}
                      warehouseStock={liveVariant.warehouseStock ?? 0}
                      symbol={symbol}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
        {filteredProductGroups.length === 0 && (
          <div className="text-center py-12">
            <p className="text-sm text-[color:var(--nb-muted)]">No items with this tag</p>
          </div>
        )}
      </div>

      {/* Session status — moved below the cards to free the top; opens to details + End sale */}
      <SessionStatus
        session={activeSession}
        showName={activeSession.sessionType !== 'oneoff' ? shows?.find(s => s.id === activeSession.showId)?.name : undefined}
        onEndSale={() => setShowStopConfirm(true)}
      />

      {/* Bottom action bar */}
      {(() => {
        const isSticky = tallyMode ? stickyBarTally : stickyBarRegister;
        return (
        <div className={isSticky ? 'fixed left-0 right-0 bottom-[var(--mp-nav-h)] z-[55] px-4 pb-2 lg:max-w-[430px] lg:left-1/2 lg:-translate-x-1/2' : 'px-4 pb-4 mt-4'}>
        <div className={cn(
          'mp-tally-action-bar rounded-2xl p-3 shadow-2xl transition-all duration-300',
        )}
          style={{ background: 'var(--card)', backdropFilter: 'blur(20px)', border: '1px solid var(--border)' }}>
          <div className="flex items-center justify-between">
            {tallyMode ? (
            <div className="flex items-center gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Sold</p>
                <p className="text-lg font-black text-foreground mp-mono leading-none">{sessionTotalUnits}</p>
              </div>
              <div className="w-px h-8 bg-border" />
              <div>
                <p className="text-xs text-muted-foreground">Total</p>
                <p className="text-lg font-black mp-gradient-text mp-mono leading-none">{symbol}{sessionTotalRevenue.toFixed(2)}</p>
              </div>
            </div>
            ) : (
            <div className="flex items-center gap-2 flex-1 min-w-0 mr-2">
              <button onClick={() => setShowBasketPreview(true)} aria-label="Open basket"
                className="relative w-12 h-14 flex-shrink-0 rounded-xl flex items-center justify-center active:scale-95 transition-all"
                style={{ border: '1px solid var(--border)', color: hasItems ? 'var(--mp-accent)' : 'var(--muted-foreground)' }}>
                <ShoppingCart size={20} />
                {hasItems && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center text-[color:var(--nb-on)]"
                    style={{ background: 'var(--mp-accent)' }}>{totalUnits}</span>
                )}
              </button>
              {/* Confirm carries the total: one button, one line — keeps the Register bar as low as Tally's */}
              <button onClick={handleConfirmButton} disabled={!hasItems}
                aria-label={`Confirm Sale, ${totalUnits} ${totalUnits === 1 ? 'item' : 'items'}, ${symbol}${totalRevenue.toFixed(2)}`}
                className={cn('flex-1 min-w-0 h-14 rounded-xl px-3 flex items-center justify-between gap-2 text-[color:var(--nb-on)] transition-all',
                  hasItems ? 'mp-btn-primary' : 'cursor-not-allowed')}
                style={hasItems ? { boxShadow: '0 0 18px color-mix(in srgb, var(--mp-accent) 30%, transparent)' } : { background: 'var(--muted)', color: 'var(--muted-foreground)' }}>
                <span className="flex items-center gap-1.5 text-sm font-black"><CheckCircle2 size={17} /> {justConfirmed ? 'Confirmed!' : 'Confirm'}</span>
                <span className="text-base font-black mp-mono">{symbol}{totalRevenue.toFixed(2)}</span>
              </button>
            </div>
            )}
            <MoshlyRadialMenu
              tallyMode={tallyMode}
              // Undo: the small button on top of the main one, one tap, no fan
              quick={settings.undoEnabled ? { label: 'Undo', icon: <RotateCcw size={15} strokeWidth={2.75} />, onSelect: handleUndo } : undefined}
              items={[
                // One switch: offers the other mode (the button already shows the current one)
                tallyMode
                  ? { key: 'register', label: 'Register', icon: <ShoppingBag size={17} />,
                      onSelect: () => switchMode('register') }
                  : { key: 'tally', label: 'Tally', icon: <Zap size={17} />,
                      // A Register basket would sit hidden in Tally mode: ask first
                      onSelect: () => { if (hasItems) setShowSwitchConfirm(true); else switchMode('tally'); } },
                ...(hasItems ? [{
                  key: 'clear', label: 'Clear', icon: <Trash2 size={17} />, danger: true,
                  onSelect: () => dispatch({ type: 'TALLY_CLEAR' }),
                }] : []),
                // Always last → sits at the top of the fan, away from the mode switches.
                // Opens the existing Stop Sale confirmation (no instant end).
                { key: 'end', label: 'End', icon: <StopCircle size={17} />, danger: true,
                  onSelect: () => setShowStopConfirm(true) },
              ]}
            />
          </div>
        </div>
      </div>
        );
      })()}
      {/* Spacer — room for the sticky action bar (single row) above the bottom nav */}
      <div className="h-44" />

      {/* Basket preview sheet (Register mode) */}
      {showBasketPreview && (
        <BasketPreview
          items={basketItems}
          totalRevenue={totalRevenue}
          symbol={symbol}
          onClose={() => setShowBasketPreview(false)}
          onAdjust={handleAdjust}
        />
      )}

      {/* Register modal (with cash drawer + iOS numpad) */}
      {showRegisterModal && (
        <RegisterModal
          items={basketItems}
          totalRevenue={totalRevenue}
          symbol={symbol}
          requireMoneyInput={requireMoneyInput}
          onConfirm={handleRegisterConfirm}
          onCancel={() => setShowRegisterModal(false)}
          onAdjust={handleAdjust}
        />
      )}

      {/* Shortfall modal — shown when cash is insufficient */}
      {showShortfallModal && (
        <ShortfallModal
          shortfall={totalRevenue - pendingMoneyIn}
          totalRevenue={totalRevenue}
          symbol={symbol}
          requireDiscountReason={settings.requireDiscountReason ?? true}
          allowSellerDebt={settings.allowSellerDebt ?? true}
          requireDebtReason={settings.requireDebtReason ?? true}
          activeMembers={teamMembers.filter(m => m.active)}
          onDiscount={handleShortfallDiscount}
          onSellerDebt={handleShortfallDebt}
          onGoBack={() => setShowShortfallModal(false)}
          onCancel={() => { setShowShortfallModal(false); setShowRegisterModal(false); }}
        />
      )}
    </div>
  );
}
