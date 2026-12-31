/**
 * Detail Info — analytics dashboard
 * Design: "Neon Ledger" — KPI cards, Recharts charts, filters, audit trail
 * Tabs: Analytics | Stock | Audit Trail
 * Filters: time range (session / all / range), tag, product
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AlertTriangle, TrendingDown, TrendingUp, ChevronDown, ChevronUp,
  Sliders, Clock, Package, BarChart2, X, UserCheck, History,
} from 'lucide-react';
import { RightDrawer } from '../components/RightDrawer';
import { AuditTimeline, auditItems, auditItemLabel } from '../components/AuditTimeline';
import { SessionHistory } from '../components/SessionHistory';
import { ExportButton } from '../components/ExportSheet';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  Cell, PieChart, Pie, Legend,
} from 'recharts';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { AuditEntry, projectTags } from '../lib/db';
import { cn } from '../lib/utils';
import { savedReason, savedText, t, timeText } from '../lib/lang';

// ── Helpers ────────────────────────────────────────────────────────────────

function formatCurrency(n: number, currency = 'EUR') {
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';
  return `${symbol}${n.toFixed(2)}`;
}


const CHART_COLORS = ['var(--mp-accent)', 'var(--mp-magenta)', 'var(--mp-cyan)', 'var(--mp-ok)', 'var(--mp-warn)', 'var(--mp-danger)'];

// ── Custom Tooltip ─────────────────────────────────────────────────────────

function ChartTooltip({ active, payload, label, currency }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="px-3 py-2 rounded-xl text-xs"
      style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)', color: 'var(--nb-ink)' }}>
      {label && <p className="text-[color:var(--nb-muted)] mb-1">{label}</p>}
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color ?? p.fill ?? 'var(--nb-ink)' }}>
          {p.name}: <strong>{typeof p.value === 'number' && p.name?.toLowerCase().includes('rev')
            ? formatCurrency(p.value, currency) : p.value}</strong>
        </p>
      ))}
    </div>
  );
}

// ── Stock Adjustment Modal ─────────────────────────────────────────────────

type AdjustmentReason = 'damaged' | 'theft' | 'counting_error' | 'restock' | 'other';

const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  damaged:        t('Damaged'),
  theft:          t('Stolen / Lost'),
  counting_error: t('Recount'),
  restock:        t('Restocked'),
  other:          t('Other'),
};

interface AdjustmentModalProps {
  variantId: string; productId: string; variantName: string; currentStock: number;
  /** Pre-fill adjuster name from active session rep name, if available */
  defaultAdjusterName?: string;
  onSave: (delta: number, reason: AdjustmentReason, notes: string, adjusterName: string) => void;
  onClose: () => void;
}

export function AdjustmentModal({ variantName, currentStock, defaultAdjusterName = '', onSave, onClose }: AdjustmentModalProps) {
  const [mode, setMode] = useState<'add' | 'remove'>('remove');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState<AdjustmentReason>('counting_error');
  const [notes, setNotes] = useState('');
  const [adjusterName, setAdjusterName] = useState(defaultAdjusterName);

  const delta = mode === 'add' ? parseInt(qty) || 0 : -(parseInt(qty) || 0);
  const newStock = Math.max(0, currentStock + delta);

  function handleApply() {
    if (!qty || parseInt(qty) <= 0) { toast.error(t('Enter a valid quantity')); return; }
    if (!adjusterName.trim()) { toast.error(t('Adjuster name is required for the audit trail')); return; }
    onSave(delta, reason, notes, adjusterName.trim());
  }

  return (
    <RightDrawer open={true} onClose={onClose} title={t('Stock Adjustment')} subtitle={variantName}>
      <div className="min-h-0 overflow-y-auto p-3 space-y-4">

        {/* Add / Remove toggle */}
        <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
          {(['remove', 'add'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={cn('flex-1 py-2.5 text-sm font-semibold transition-colors flex items-center justify-center gap-1.5',
                mode === m ? 'text-foreground' : 'text-muted-foreground')}
              style={mode === m ? { background: m === 'remove' ? 'color-mix(in srgb, var(--mp-danger) 20%, transparent)' : 'color-mix(in srgb, var(--mp-ok) 20%, transparent)' } : { background: 'var(--muted)' }}>
              {m === 'remove' ? <><TrendingDown size={14} /> {t('Remove')}</> : <><TrendingUp size={14} /> {t('Add')}</>}
            </button>
          ))}
        </div>

        {/* Quantity */}
        <input type="number" min="1" value={qty} onChange={e => setQty(e.target.value)}
          className="w-full px-3 py-2 rounded-lg text-lg font-bold text-center text-foreground border focus:outline-none"
          style={{ background: 'var(--input)', borderColor: 'var(--border)' }} />

        {/* Current → New preview */}
        <div className="flex items-center justify-between px-3 py-2 rounded-lg" style={{ background: 'var(--muted)' }}>
          <span className="text-xs text-muted-foreground">{t('Current → New')}</span>
          <span className="text-sm font-bold">
            <span className="text-foreground">{currentStock}</span>
            <span className="text-muted-foreground mx-1">→</span>
            <span className={newStock < currentStock ? 'text-[color:var(--mp-danger)]' : 'text-[color:var(--mp-ok)]'}>{newStock}</span>
          </span>
        </div>

        {/* Reason grid */}
        <div>
          <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Reason')}</label>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(ADJUSTMENT_REASON_LABELS) as AdjustmentReason[]).map(r => (
              <button key={r} onClick={() => setReason(r)}
                className={cn('py-2 rounded-lg text-xs font-semibold',
                  reason === r ? 'text-primary' : 'text-muted-foreground')}
                style={reason === r
                  ? { background: 'color-mix(in srgb, var(--mp-accent) 15%, transparent)', border: '1px solid var(--primary)', color: 'var(--primary)' }
                  : { background: 'var(--muted)', border: '1px solid var(--border)' }}>
                {ADJUSTMENT_REASON_LABELS[r]}
              </button>
            ))}
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Notes (optional)')}</label>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Describe what happened…')}
            className="w-full px-3 py-2 rounded-lg text-sm text-foreground border focus:outline-none placeholder:text-muted-foreground"
            style={{ background: 'var(--input)', borderColor: 'var(--border)' }} />
        </div>

        {/* Adjuster signature — required for audit trail */}
        <div>
          <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 flex items-center gap-1">
            <UserCheck size={11} className="text-primary" />
            {t('Adjusted By')} <span className="text-destructive ml-0.5">*</span>
          </label>
          <input
            value={adjusterName}
            onChange={e => setAdjusterName(e.target.value)}
            placeholder={t('Your name (required for audit)')}
            className={cn(
              'w-full px-3 py-2.5 rounded-lg text-sm text-foreground border focus:outline-none placeholder:text-muted-foreground transition-colors',
              !adjusterName.trim() ? 'border-border focus:border-primary' : 'border-primary/50'
            )}
            style={{ background: 'var(--input)', borderColor: adjusterName.trim() ? 'color-mix(in srgb, var(--mp-accent) 40%, transparent)' : undefined }}
          />
          <p className="text-[10px] text-muted-foreground/60 mt-1">{t('Logged to the audit trail for accountability')}</p>
        </div>

      </div>
      <div className="flex gap-2 p-3 flex-shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground"
          style={{ border: '1px solid var(--border)' }}>{t('Cancel')}</button>
        <button onClick={handleApply}
          className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary">
          {t('Apply Adjustment')}
        </button>
      </div>
    </RightDrawer>
  );
}

// ── Main Screen ────────────────────────────────────────────────────────────

type TimeRange = 'session' | 'all' | 'range';
type Tab = 'analytics' | 'stock' | 'sessions';

// Local date (not UTC) so "today" matches the phone's clock after midnight
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function DetailInfo() {
  const { state, adjustStock, getVariantStockStatus, getAuditLog } = useMerchPad();
  const productOf = useCallback((variantId: string) =>
    state.products.find(p => p.variants.some(v => v.id === variantId))?.name, [state.products]);
  const { products, activeSession, settings } = state;
  const currency = settings.currency ?? 'EUR';

  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  const [adjustingVariant, setAdjustingVariant] = useState<{
    variantId: string; productId: string; variantName: string; currentStock: number;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('analytics');

  // Filters
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [rangeFrom, setRangeFrom] = useState(todayISO);
  const [rangeTo, setRangeTo] = useState(todayISO);
  const [auditLimit, setAuditLimit] = useState(20);

  // Shared time filter (sales stats + activity log)
  const inTimeRange = useCallback((ts: string) => {
    if (timeRange === 'session') return !!activeSession && ts >= activeSession.startedAt;
    if (timeRange === 'range') {
      const t = new Date(ts).getTime();
      const from = new Date(`${rangeFrom}T00:00:00`).getTime();
      const to = new Date(`${rangeTo}T23:59:59.999`).getTime();
      return t >= from && t <= to;
    }
    return true;
  }, [timeRange, activeSession, rangeFrom, rangeTo]);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterProduct, setFilterProduct] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);

  const activeProducts = useMemo(() => products.filter(p => p.status !== 'suspended'), [products]);

  const categories = useMemo(() => {
    return projectTags(activeProducts);
  }, [activeProducts]);

  useEffect(() => {
    async function load() {
      // Scoped to the active project — stats must never mix projects
      const all = await getAuditLog();
      setAuditEntries([...all].sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
    }
    load();
  }, [activeSession, products, getAuditLog]);

  // variant → product lookup for filters
  const variantProductMap = useMemo(() => {
    const map = new Map<string, { productId: string; tags: string[] }>();
    for (const p of activeProducts) {
      for (const v of p.variants) {
        map.set(v.id, { productId: p.id, tags: p.tags ?? [] });
      }
    }
    return map;
  }, [activeProducts]);

  // ── Filtered sale entries ──────────────────────────────────────────────

  // Every variant of this project's products (suspended included). Sale lines for variants
  // outside this set belong to another project (legacy mis-tagged data) and are ignored.
  const projectVariantIds = useMemo(
    () => new Set(products.flatMap(p => p.variants.map(v => v.id))),
    [products]);

  // Every confirmed (not undone) sale, newest first — what the exports hold
  const confirmedSales = useMemo(() => {
    // A sale can be undone (tally_voided) and redone (tally_confirmed again) — keep each sale
    // once, at its original time, and only if its latest event is a confirm.
    const byBatch = new Map<string, { first: AuditEntry; lastAction: string; lastTs: string }>();
    for (const e of auditEntries) {
      if (e.action !== 'tally_confirmed' && e.action !== 'tally_voided') continue;
      const cur = byBatch.get(e.entityId);
      if (!cur) {
        byBatch.set(e.entityId, { first: e, lastAction: e.action, lastTs: e.timestamp });
        continue;
      }
      if (e.action === 'tally_confirmed' && e.timestamp < cur.first.timestamp) cur.first = e;
      if (e.timestamp >= cur.lastTs) { cur.lastAction = e.action; cur.lastTs = e.timestamp; }
    }
    return Array.from(byBatch.values())
      .filter(b => b.lastAction === 'tally_confirmed' && b.first.action === 'tally_confirmed')
      .map(b => b.first)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [auditEntries]);

  // The same, unfiltered but only with lines for this project's variants — shared with the Sessions tab
  const projectSaleEntries = useMemo(() => confirmedSales.flatMap(e => {
    const items = e.newValue as Array<{ variantId: string }> | undefined;
    if (!Array.isArray(items)) return [];
    const own = items.filter(i => projectVariantIds.has(i.variantId));
    if (own.length === 0) return [];
    return own.length === items.length ? [e] : [{ ...e, newValue: own }];
  }), [confirmedSales, projectVariantIds]);

  const filteredSaleEntries = useMemo(() => {
    let entries = projectSaleEntries;

    // Time filter
    entries = entries.filter(e => inTimeRange(e.timestamp));

    // Product and tag filters: keep the matching lines only, a sale can hold other products too
    if (filterProduct !== 'all' || filterCategory !== 'all') {
      entries = entries.flatMap(e => {
        const items = (e.newValue as Array<{ variantId: string }> | undefined)?.filter(i => {
          const p = variantProductMap.get(i.variantId);
          return !!p && (filterProduct === 'all' || p.productId === filterProduct)
            && (filterCategory === 'all' || p.tags.includes(filterCategory));
        });
        return items?.length ? [{ ...e, newValue: items }] : [];
      });
    }

    return entries;
  }, [projectSaleEntries, inTimeRange, filterProduct, filterCategory, variantProductMap]);

  // ── KPI metrics ────────────────────────────────────────────────────────

  // Current unit cost per variant — fallback for sales recorded before costs were snapshotted
  const currentCost = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products) for (const v of p.variants) if (v.unitCost !== undefined) m.set(v.id, v.unitCost);
    return m;
  }, [products]);

  const { totalRevenue, totalUnitsSold, totalBatches, avgBatchValue, totalCost, unitsWithoutCost } = useMemo(() => {
    let rev = 0, units = 0, cost = 0, noCost = 0;
    const batches = filteredSaleEntries.length;
    for (const e of filteredSaleEntries) {
      const items = e.newValue as Array<{ variantId: string; qty: number; unitPrice: number; unitCost?: number }> | undefined;
      if (!items) continue;
      for (const i of items) {
        rev += i.qty * i.unitPrice; units += i.qty;
        const c = i.unitCost ?? currentCost.get(i.variantId);
        if (c === undefined) noCost += i.qty; else cost += i.qty * c;
      }
    }
    return {
      totalRevenue: rev, totalUnitsSold: units, totalBatches: batches,
      avgBatchValue: batches > 0 ? rev / batches : 0, totalCost: cost, unitsWithoutCost: noCost,
    };
  }, [filteredSaleEntries, currentCost]);
  const totalProfit = totalRevenue - totalCost;

  // ── Sales over time (15-min buckets) ──────────────────────────────────

  const salesOverTime = useMemo(() => {
    if (filteredSaleEntries.length === 0) return [];
    const buckets: Record<string, { time: string; revenue: number; units: number }> = {};
    for (const e of filteredSaleEntries) {
      const d = new Date(e.timestamp);
      d.setMinutes(Math.floor(d.getMinutes() / 15) * 15, 0, 0);
      const key = d.toISOString();
      const label = timeText(d);
      if (!buckets[key]) buckets[key] = { time: label, revenue: 0, units: 0 };
      const items = e.newValue as Array<{ qty: number; unitPrice: number }> | undefined;
      if (items) for (const i of items) { buckets[key].revenue += i.qty * i.unitPrice; buckets[key].units += i.qty; }
    }
    // By moment, not by clock label: a night's sales go past midnight
    return Object.entries(buckets).sort(([a], [b]) => a.localeCompare(b)).map(([, bucket]) => bucket);
  }, [filteredSaleEntries]);

  // ── Revenue by product ─────────────────────────────────────────────────

  const revenueByProduct = useMemo(() => {
    const map: Record<string, { name: string; revenue: number; units: number }> = {};
    for (const e of filteredSaleEntries) {
      const items = e.newValue as Array<{ qty: number; unitPrice: number; variantName?: string; productName?: string }> | undefined;
      if (!items) continue;
      for (const i of items) {
        const name = i.productName ?? i.variantName ?? t('Unknown');
        if (!map[name]) map[name] = { name, revenue: 0, units: 0 };
        map[name].revenue += i.qty * i.unitPrice;
        map[name].units += i.qty;
      }
    }
    return Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  }, [filteredSaleEntries]);

  // ── Stock health ────────────────────────────────────────────────────────

  const stockHealth = useMemo(() => {
    let high = 0, medium = 0, low = 0, empty = 0;
    for (const p of activeProducts) {
      for (const v of p.variants) {
        const s = getVariantStockStatus(v);
        if (s === 'high') high++;
        else if (s === 'medium') medium++;
        else if (s === 'low') low++;
        else empty++;
      }
    }
    return [
      { name: t('High'), value: high, color: 'var(--mp-ok)' },
      { name: t('Medium'), value: medium, color: 'var(--mp-warn)' },
      { name: t('Low'), value: low, color: 'var(--mp-danger)' },
      { name: t('Empty'), value: empty, color: 'var(--nb-muted)' },
    ].filter(d => d.value > 0);
  }, [activeProducts, getVariantStockStatus]);

  const lowStockVariants = useMemo(() => activeProducts.flatMap(p =>
    p.variants.filter(v => { const s = getVariantStockStatus(v); return s === 'low' || s === 'empty'; })
      .map(v => ({ variant: v, productName: p.name, productId: p.id }))
  ), [activeProducts, getVariantStockStatus]);

  const handleAdjust = useCallback(async (
    delta: number, reason: AdjustmentReason, notes: string, adjusterName: string
  ) => {
    if (!adjustingVariant) return;
    await adjustStock(adjustingVariant.variantId, adjustingVariant.productId, adjustingVariant.variantName, delta, reason, notes, adjusterName);
    setAdjustingVariant(null);
    toast.success(t('Stock adjusted'));
    const all = await getAuditLog();
    setAuditEntries([...all].sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
  }, [adjustingVariant, adjustStock, getAuditLog]);

  function exportCSV() {
    const rows = [
      [t('Timestamp'), t('Action'), t('Items'), t('Description'), t('Actor'), t('Reason')],
      ...auditEntries.map(e => [e.timestamp, e.action, auditItemLabel(auditItems(e), productOf), savedText(e.description), e.actorName, e.reason ? savedReason(e.reason) : '']),
    ];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `merchpad-audit-${new Date().toISOString().split('T')[0]}.csv`;
    a.click(); URL.revokeObjectURL(url);
    toast.success(t('CSV exported'));
  }

  const activeFiltersCount = (timeRange !== 'all' ? 1 : 0) + (filterCategory !== 'all' ? 1 : 0) + (filterProduct !== 'all' ? 1 : 0);

  const pillStyle = (active: boolean) => {
    if (active) return { background: 'var(--mp-primary-fill)' };
    return { background: 'var(--pill-bg)', border: '1px solid var(--pill-border)' };
  };

  return (
    <div className="min-h-full animate-fade-in">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold text-[color:var(--mp-accent)] uppercase tracking-widest mb-1">{t('Stats')}</p>
          <h1 className="m-title">
            {t('Analytics')}
          </h1>
        </div>
        <div className="mt-1">
          <ExportButton auditEntries={confirmedSales} />
        </div>
      </div>

      {/* Filter bar */}
      <div className="px-4 mb-3">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
          {/* Time range pills */}
          {(['session', 'all', 'range'] as TimeRange[]).map(range => (
            <button key={range} onClick={() => setTimeRange(range)}
              className={cn('flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-all capitalize',
                timeRange === range ? 'text-[color:var(--nb-on)]' : 'text-[var(--pill-text)] hover:text-[color:var(--nb-muted)]')}
              style={pillStyle(timeRange === range)}>
              {range === 'session' ? t('Session') : range === 'range' ? t('Range') : t('All Time')}
            </button>
          ))}

          {activeTab !== 'sessions' && (<>
          <div className="w-px h-4 bg-[color:var(--nb-line-strong)] flex-shrink-0" />

          {/* Tag filter */}
          {categories.length > 0 && (
            <select value={filterCategory} onChange={e => setFilterCategory(e.target.value)}
              className="flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold text-[var(--pill-text)] bg-[var(--pill-bg)] border border-[var(--pill-border)] focus:outline-none appearance-none cursor-pointer">
              <option value="all">{t('Tags')}</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}

          {/* Product filter */}
          <select value={filterProduct} onChange={e => setFilterProduct(e.target.value)}
            className="flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold text-[var(--pill-text)] bg-[var(--pill-bg)] border border-[var(--pill-border)] focus:outline-none appearance-none cursor-pointer">
            <option value="all">{t('All Products')}</option>
            {activeProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          </>)}

          {activeFiltersCount > 0 && (
            <button onClick={() => { setTimeRange('all'); setFilterCategory('all'); setFilterProduct('all'); }}
              className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold text-[color:var(--mp-danger)]"
              style={{ background: 'color-mix(in srgb, var(--mp-danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
              <X size={10} /> {t('Clear')}
            </button>
          )}
        </div>
        {timeRange === 'range' && (
          <div className="flex items-center gap-2 mt-2 animate-fade-in">
            <input type="date" value={rangeFrom} max={rangeTo} onChange={e => setRangeFrom(e.target.value || todayISO())}
              className="flex-1 min-w-0 h-11 px-3 rounded-xl text-sm font-semibold text-foreground bg-[var(--pill-bg)] border border-[var(--pill-border)] focus:outline-none" />
            <span className="text-xs text-[color:var(--nb-muted)] flex-shrink-0">{t('to')}</span>
            <input type="date" value={rangeTo} min={rangeFrom} onChange={e => setRangeTo(e.target.value || todayISO())}
              className="flex-1 min-w-0 h-11 px-3 rounded-xl text-sm font-semibold text-foreground bg-[var(--pill-bg)] border border-[var(--pill-border)] focus:outline-none" />
          </div>
        )}
      </div>

      {/* KPI Cards — not on Sessions: each session card carries its own numbers */}
      {activeTab !== 'sessions' && (
      <div className="px-4 grid grid-cols-2 gap-2 mb-4">
        {[
          { label: t('Revenue'), value: formatCurrency(totalRevenue), sub: t(totalUnitsSold === 1 ? '1 unit' : '{n} units', { n: totalUnitsSold }), color: 'var(--mp-ok)', trend: null },
          { label: t('Avg Batch'), value: formatCurrency(avgBatchValue), sub: t(totalBatches === 1 ? '1 batch' : '{n} batches', { n: totalBatches }), color: 'var(--mp-accent)', trend: null },
          { label: t('Units Sold'), value: totalUnitsSold.toString(), sub: t('items sold'), color: 'var(--mp-cyan)', trend: null },
          { label: t('Stock Alerts'), value: lowStockVariants.length.toString(), sub: t('variants low/empty'), color: lowStockVariants.length > 0 ? 'var(--mp-danger)' : 'var(--mp-ok)', trend: null },
          { label: t('Total Cost'), value: formatCurrency(totalCost),
            sub: unitsWithoutCost > 0 ? t(unitsWithoutCost === 1 ? '1 unit without cost' : '{n} units without cost', { n: unitsWithoutCost }) : t('unit cost × sold'),
            subWarn: unitsWithoutCost > 0, color: 'var(--mp-warn)', trend: null },
          { label: t('Total Profit'), value: formatCurrency(totalProfit),
            sub: totalRevenue > 0 ? t('{n}% margin', { n: Math.round((totalProfit / totalRevenue) * 100) }) : t('revenue − cost'),
            color: totalProfit < 0 ? 'var(--mp-danger)' : 'var(--mp-magenta)', trend: null },
        ].map(({ label, value, sub, color, subWarn }: { label: string; value: string; sub: string; color: string; subWarn?: boolean }) => (
          <div key={label} className="mp-card p-3.5 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-16 h-16 rounded-full opacity-10 -translate-y-4 translate-x-4"
              style={{ background: color }} />
            <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">{label}</p>
            <p className="text-2xl font-black leading-none mb-1" style={{ color, fontVariantNumeric: 'tabular-nums' }}>{value}</p>
            <p className={cn('text-xs', subWarn ? 'text-[color:var(--mp-warn)]' : 'text-[color:var(--nb-muted)]')}>{sub}</p>
          </div>
        ))}
      </div>
      )}

      {/* Tabs */}
      <div className="px-4 mb-4">
        <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--pill-border)', background: 'var(--pill-bg)' }}>
          {([
            { id: 'analytics', label: t('Charts'), icon: BarChart2 },
            { id: 'stock', label: t('Stock'), icon: Package },
            { id: 'sessions', label: t('Sessions'), icon: History },
          ] as { id: Tab; label: string; icon: any }[]).map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setActiveTab(id)}
              className={cn('flex-1 py-2.5 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5',
                activeTab === id ? 'text-[color:var(--nb-on)]' : 'text-[var(--pill-text)]')}
              style={pillStyle(activeTab === id)}>
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pb-6">

        {/* ── Analytics Tab ─────────────────────────────────────────────── */}
        {activeTab === 'analytics' && (
          <div className="space-y-4">

            {/* Sales over time */}
            <div className="mp-card p-4">
              <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-3">{t('Revenue Over Time')}</p>
              {salesOverTime.length > 0 ? (
                <ResponsiveContainer width="100%" height={160}>
                  <AreaChart data={salesOverTime} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                    <defs>
                      <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--mp-accent)" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="var(--mp-accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="time" tick={{ fill: 'var(--nb-muted)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--nb-muted)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={v => `${formatCurrency(0, currency)[0]}${v}`} />
                    <Tooltip content={<ChartTooltip />} />
                    <Area type="monotone" dataKey="revenue" name={t('Revenue')} stroke="var(--mp-accent)" strokeWidth={2}
                      fill="url(#revGrad)" dot={false} activeDot={{ r: 4, fill: 'var(--mp-accent)' }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-40 flex items-center justify-center">
                  <p className="text-sm text-[color:var(--nb-muted)]">{t('No sales data for this period')}</p>
                </div>
              )}
            </div>

            {/* Units sold over time */}
            {salesOverTime.length > 0 && (
              <div className="mp-card p-4">
                <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-3">{t('Units Sold Over Time')}</p>
                <ResponsiveContainer width="100%" height={130}>
                  <BarChart data={salesOverTime} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                    <XAxis dataKey="time" tick={{ fill: 'var(--nb-muted)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--nb-muted)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip currency={currency} />} />
                    <Bar dataKey="units" name={t('Units')} radius={[4, 4, 0, 0]}>
                      {salesOverTime.map((_, i) => (
                        <Cell key={i} fill={`rgba(192,38,211,${0.5 + (i / salesOverTime.length) * 0.5})`} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Revenue by product */}
            {revenueByProduct.length > 0 && (
              <div className="mp-card p-4">
                <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-3">{t('Revenue by Product')}</p>
                <ResponsiveContainer width="100%" height={Math.max(120, revenueByProduct.length * 36)}>
                  <BarChart data={revenueByProduct} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
                    <XAxis type="number" tick={{ fill: 'var(--nb-muted)', fontSize: 10 }} axisLine={false} tickLine={false}
                      tickFormatter={v => formatCurrency(v, currency)} />
                    <YAxis type="category" dataKey="name" tick={{ fill: 'var(--nb-muted)', fontSize: 11 }} axisLine={false}
                      tickLine={false} width={80} />
                    <Tooltip content={<ChartTooltip currency={currency} />} />
                    <Bar dataKey="revenue" name={t('Revenue')} radius={[0, 4, 4, 0]}>
                      {revenueByProduct.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Stock health donut */}
            {stockHealth.length > 0 && (
              <div className="mp-card p-4">
                <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-3">{t('Stock Health')}</p>
                <div className="flex items-center gap-4">
                  <ResponsiveContainer width={120} height={120}>
                    <PieChart>
                      <Pie data={stockHealth} dataKey="value" cx="50%" cy="50%" innerRadius={32} outerRadius={52}
                        paddingAngle={3} strokeWidth={0}>
                        {stockHealth.map((d, i) => <Cell key={i} fill={d.color} />)}
                      </Pie>
                      <Tooltip content={<ChartTooltip currency={currency} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex-1 space-y-2">
                    {stockHealth.map(d => (
                      <div key={d.name} className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
                          <span className="text-xs text-[color:var(--nb-muted)]">{d.name}</span>
                        </div>
                        <span className="text-xs font-bold" style={{ color: d.color }}>{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Top items table */}
            {revenueByProduct.length > 0 && (
              <div className="mp-card mp-top-items overflow-hidden">
                <div className="px-3 py-2.5 border-b border-[color:var(--nb-line)] flex items-center justify-between">
                  <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">{t('Top Items')}</p>
                  <p className="text-xs text-[color:var(--nb-muted)]">{t('Revenue · Units')}</p>
                </div>
                {revenueByProduct.map((item, i) => (
                  <div key={item.name} className="flex items-center gap-3 px-3 py-2.5 border-b border-[color:var(--nb-card)] last:border-0">
                    <span className="text-xs font-bold text-[color:var(--nb-muted)] w-5 text-center">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-[color:var(--nb-ink)] truncate">{item.name}</p>
                      {/* Mini bar */}
                      <div className="mt-1 h-1 rounded-full bg-[color:var(--nb-line)] overflow-hidden">
                        <div className="h-full rounded-full transition-all"
                          style={{ width: `${(item.revenue / revenueByProduct[0].revenue) * 100}%`, background: CHART_COLORS[i % CHART_COLORS.length] }} />
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-[color:var(--nb-ink)]">{formatCurrency(item.revenue, currency)}</p>
                      <p className="text-xs text-[color:var(--nb-muted)]">×{item.units}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filteredSaleEntries.length === 0 && (
              <div className="text-center py-12">
                <BarChart2 size={32} className="text-[color:var(--nb-muted)] mx-auto mb-3" />
                <p className="text-sm font-semibold text-[color:var(--nb-muted)]">{t('No sales data')}</p>
                <p className="text-xs text-[color:var(--nb-muted)] mt-1">{t('Start a sale session to see analytics here')}</p>
              </div>
            )}
          </div>
        )}

        {/* ── Stock Tab ─────────────────────────────────────────────────── */}
        {activeTab === 'stock' && (
          <div className="space-y-3">
            {lowStockVariants.length > 0 && (
              <div className="rounded-xl overflow-hidden"
                style={{ border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)', background: 'color-mix(in srgb, var(--mp-danger) 5%, transparent)' }}>
                <div className="flex items-center gap-2 px-3 py-2 border-b border-[color:color-mix(in_srgb,_var(--mp-danger)_20%,_transparent)]">
                  <AlertTriangle size={14} className="text-[color:var(--mp-danger)]" />
                  <span className="text-xs font-bold text-[color:var(--mp-danger)] uppercase tracking-wider">{t('{n} Low / Empty', { n: lowStockVariants.length })}</span>
                </div>
                {lowStockVariants.map(({ variant, productName, productId }) => {
                  const status = getVariantStockStatus(variant);
                  return (
                    <div key={variant.id} className="flex items-center justify-between px-3 py-2.5 border-b border-[color:color-mix(in_srgb,_var(--mp-danger)_10%,_transparent)] last:border-0">
                      <div>
                        <p className="text-sm font-semibold text-[color:var(--nb-ink)]">{variant.name}</p>
                        <p className="text-xs text-[color:var(--nb-muted)]">{productName}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn('text-sm font-bold', status === 'empty' ? 'text-[color:var(--mp-danger)]' : 'text-[color:var(--mp-warn)]')}>
                          {variant.currentStock}
                        </span>
                        <button onClick={() => setAdjustingVariant({ variantId: variant.id, productId, variantName: variant.name, currentStock: variant.currentStock })}
                          className="px-2 py-1 rounded-lg text-xs font-semibold text-[color:var(--mp-accent)]"
                          style={{ background: 'color-mix(in srgb, var(--mp-accent) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-accent) 20%, transparent)' }}>
                          {t('Adjust')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeProducts.map(product => (
              <div key={product.id} className="mp-card overflow-hidden">
                <button onClick={() => setExpandedProduct(expandedProduct === product.id ? null : product.id)}
                  className="w-full flex items-center justify-between p-3">
                  <div className="flex items-center gap-3">
                    <Package size={15} className="text-[color:var(--mp-accent)]" />
                    <div className="text-left">
                      <p className="text-sm font-semibold text-[color:var(--nb-ink)]">{product.name}</p>
                      <p className="text-xs text-[color:var(--nb-muted)]">{t(product.variants.length === 1 ? '1 variant' : '{n} variants', { n: product.variants.length })}</p>
                    </div>
                  </div>
                  {expandedProduct === product.id ? <ChevronUp size={14} className="text-[color:var(--nb-muted)]" /> : <ChevronDown size={14} className="text-[color:var(--nb-muted)]" />}
                </button>
                {expandedProduct === product.id && (
                  <div className="border-t border-[color:var(--nb-line)] divide-y divide-[color:var(--nb-card)]">
                    {product.variants.map(v => {
                      const status = getVariantStockStatus(v);
                      const stockColor = status === 'high' ? 'var(--mp-ok)' : status === 'medium' ? 'var(--mp-warn)' : 'var(--mp-danger)';
                      const pct = v.initialStock > 0 ? (v.currentStock / v.initialStock) * 100 : 0;
                      return (
                        <div key={v.id} className="px-3 py-2.5">
                          <div className="flex items-center justify-between mb-1.5">
                            <div>
                              <p className="text-sm text-[color:var(--nb-ink)]">{v.name}</p>
                              <p className="text-xs text-[color:var(--nb-muted)]">{formatCurrency(v.price, currency)}</p>
                            </div>
                            <div className="flex items-center gap-3">
                              <div className="text-right">
                                <p className="text-sm font-bold" style={{ color: stockColor }}>{v.currentStock}</p>
                                <p className="text-xs text-[color:var(--nb-muted)]">{t('of {initialStock}', { initialStock: v.initialStock })}</p>
                              </div>
                              <button onClick={() => setAdjustingVariant({ variantId: v.id, productId: product.id, variantName: v.name, currentStock: v.currentStock })}
                                className="p-1.5 rounded-lg text-[color:var(--nb-muted)] hover:text-[color:var(--nb-ink)]"
                                style={{ border: '1px solid var(--nb-line-strong)' }}>
                                <Sliders size={13} />
                              </button>
                            </div>
                          </div>
                          {/* Stock bar */}
                          <div className="h-1.5 rounded-full bg-[color:var(--nb-line)] overflow-hidden">
                            <div className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, background: stockColor }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Sessions Tab ──────────────────────────────────────────────── */}
        {activeTab === 'sessions' && (
          <SessionHistory
            saleEntries={projectSaleEntries}
            auditEntries={auditEntries}
            inTimeRange={inTimeRange}
            currentCost={currentCost}
            currency={currency}
            productOf={productOf}
          />
        )}

      </div>

      {/* ── Activity (audit log) — follows the time filter above.
             Hidden on Sessions: each session carries its own activity. ── */}
      {activeTab !== 'sessions' && (() => {
        const visible = auditEntries.filter(e => {
          if (!inTimeRange(e.timestamp)) return false;
          const items = auditItems(e);
          return items.length === 0 || items.some(i => projectVariantIds.has(i.variantId));
        });
        return (
          <div className="px-4 pb-6">
            <div className="flex items-center gap-2 mb-3">
              <Clock size={14} className="text-[color:var(--nb-muted)]" />
              <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">{t('Activity')}</p>
              <span className="text-xs text-[color:var(--nb-muted)]">· {visible.length}</span>
            </div>
            <AuditTimeline entries={visible.slice(0, auditLimit)} productOf={productOf} />
            {visible.length > auditLimit && (
              <button onClick={() => setAuditLimit(n => n + 30)}
                className="w-full mt-1 py-3 rounded-xl text-sm font-semibold text-[var(--pill-text)]"
                style={{ border: '1px solid var(--pill-border)', background: 'var(--pill-bg)' }}>{t('Show more ({n})', { n: visible.length - auditLimit })}</button>
            )}
          </div>
        );
      })()}

      {/* Adjustment modal */}
      {adjustingVariant && (
        <AdjustmentModal
          {...adjustingVariant}
          defaultAdjusterName={activeSession?.repName ?? state.repName}
          onSave={handleAdjust}
          onClose={() => setAdjustingVariant(null)}
        />
      )}
    </div>
  );
}
