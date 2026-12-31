/**
 * EndSaleScreen — explicit "Stop Sale → Archive" flow
 * Design: "Neon Ledger" — full-screen confirmation with session summary
 * Triggered from Tally Counter via a prominent "Stop Sale" button
 * Shows: units sold, revenue, top items, duration, then archives to history
 */

import { useState, useEffect } from 'react';
import { useLocation } from 'wouter';
import { Archive, TrendingUp, Clock, Package, ChevronRight, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { getDB, TallyBatch } from '../lib/db';
import { t, timeText } from '../lib/lang';

function formatDuration(startIso: string): string {
  const ms = Date.now() - new Date(startIso).getTime();
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

interface SessionSummary {
  totalBatches: number;
  totalUnits: number;
  totalRevenue: number;
  topItems: Array<{ name: string; qty: number; revenue: number }>;
  batches: TallyBatch[];
}

async function buildSummary(sessionId: string): Promise<SessionSummary> {
  const db = await getDB();
  const batches = (await db.getAllFromIndex('tallyBatches', 'by-session', sessionId))
    .filter(b => b.status !== 'voided');

  const itemMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  let totalUnits = 0;
  let totalRevenue = 0;

  for (const batch of batches) {
    for (const item of batch.items) {
      totalUnits += item.qty;
      totalRevenue += item.qty * item.unitPrice;
      if (!itemMap[item.variantId]) {
        itemMap[item.variantId] = { name: item.variantName, qty: 0, revenue: 0 };
      }
      itemMap[item.variantId].qty += item.qty;
      itemMap[item.variantId].revenue += item.qty * item.unitPrice;
    }
  }

  const topItems = Object.values(itemMap)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  return { totalBatches: batches.length, totalUnits, totalRevenue, topItems, batches };
}

export default function EndSaleScreen() {
  const [, navigate] = useLocation();
  const { state, endSession } = useMerchPad();
  const { activeSession, settings } = state;
  const currency = settings.currency ?? 'EUR';
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';

  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!activeSession) { navigate('/tally'); return; }
    buildSummary(activeSession.id).then(s => {
      setSummary(s);
      setLoading(false);
    });
  }, [activeSession, navigate]);

  async function handleArchive() {
    setConfirming(true);
    await endSession();
    setConfirmed(true);
    setConfirming(false);
    toast.success(t('Session archived successfully'));
    setTimeout(() => navigate('/'), 1500);
  }

  if (!activeSession) return null;

  return (
    <div className="min-h-full animate-fade-in">
      {/* Header */}
      <div className="px-4 pt-4 pb-2">
        <button onClick={() => navigate('/tally')}
          className="flex items-center gap-1 text-xs text-[color:var(--nb-muted)] hover:text-[color:var(--nb-muted)] mb-3 transition-colors">
          {t('← Back to Tally')}
        </button>
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: 'color-mix(in srgb, var(--mp-danger) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 25%, transparent)' }}>
            <Archive size={20} className="text-[color:var(--mp-danger)]" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[color:var(--mp-danger)] uppercase tracking-widest">{t('Stop Sale')}</p>
            <h1 className="text-xl font-black text-[color:var(--nb-ink)] leading-tight" style={{ letterSpacing: '-0.03em' }}>
              {t('Archive Session')}
            </h1>
          </div>
        </div>
        <p className="text-sm text-[color:var(--nb-muted)]">
          {t('Review the session summary before archiving. This action cannot be undone.')}
        </p>
      </div>

      {/* Session meta */}
      <div className="mx-4 mt-3 rounded-xl p-3 flex items-center gap-3"
        style={{ background: 'var(--nb-card)', border: '1px solid var(--nb-line-strong)' }}>
        <Clock size={14} className="text-[color:var(--nb-muted)] flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-[color:var(--nb-ink)]">{activeSession.repName}</p>
          <p className="text-xs text-[color:var(--nb-muted)]">
            {activeSession.standName ? `${activeSession.standName} · ` : ''}
            {t('Started {time} · {ago} ago', { time: timeText(activeSession.startedAt), ago: formatDuration(activeSession.startedAt) })}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-6 h-6 rounded-full border-2 border-[color:var(--mp-accent)] border-t-transparent animate-spin" />
        </div>
      ) : summary && (
        <div className="px-4 mt-4 space-y-4">
          {/* Summary stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: t('Batches'), value: summary.totalBatches, icon: Package },
              { label: t('Units'), value: summary.totalUnits, icon: TrendingUp },
              { label: t('Revenue'), value: `${symbol}${summary.totalRevenue.toFixed(2)}`, icon: TrendingUp },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className="mp-card p-3 text-center">
                <p className="text-xs text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">{label}</p>
                <p className="text-lg font-black text-[color:var(--nb-ink)] leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</p>
              </div>
            ))}
          </div>

          {/* Top items */}
          {summary.topItems.length > 0 && (
            <div className="mp-card overflow-hidden">
              <div className="px-3 py-2 border-b border-[color:var(--nb-line)]">
                <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">{t('Top Items')}</p>
              </div>
              <div className="divide-y divide-[color:var(--nb-card)]">
                {summary.topItems.map((item, i) => (
                  <div key={item.name} className="flex items-center justify-between px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-bold text-[color:var(--nb-muted)] w-4 text-center">{i + 1}</span>
                      <span className="text-sm text-[color:var(--nb-muted)]">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-[color:var(--nb-ink)]">×{item.qty}</span>
                      <span className="text-xs text-[color:var(--nb-muted)]">{symbol}{item.revenue.toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {summary.totalBatches === 0 && (
            <div className="rounded-xl p-4 flex items-center gap-3"
              style={{ background: 'color-mix(in srgb, var(--mp-warn) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 20%, transparent)' }}>
              <AlertTriangle size={16} className="text-[color:var(--mp-warn)] flex-shrink-0" />
              <p className="text-sm text-[color:var(--nb-muted)]">{t('No sales were recorded in this session.')}</p>
            </div>
          )}

          {/* Archive CTA */}
          <div className="rounded-2xl p-4 space-y-3"
            style={{ background: 'color-mix(in srgb, var(--mp-danger) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} className="text-[color:var(--mp-danger)] flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[color:var(--nb-muted)] leading-relaxed">
                {t('Archiving will close this session permanently. The session data, audit trail, and all sale records will be preserved in history.')}
              </p>
            </div>

            {confirmed ? (
              <div className="flex items-center justify-center gap-2 py-3">
                <div className="w-5 h-5 rounded-full flex items-center justify-center bg-[color:var(--mp-ok)]">
                  <span className="text-black text-xs font-bold">✓</span>
                </div>
                <span className="text-sm font-bold text-[color:var(--mp-ok)]">{t('Session Archived')}</span>
              </div>
            ) : (
              <button
                onClick={handleArchive}
                disabled={confirming}
                className="w-full py-4 rounded-xl text-base font-black text-[color:var(--nb-on)] flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60"
                style={{ background: 'var(--mp-danger-fill)', boxShadow: '0 0 24px color-mix(in srgb, var(--mp-danger) 25%, transparent)' }}>
                {confirming ? (
                  <div className="w-5 h-5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                ) : (
                  <><Archive size={18} /> {t('Archive Session')}</>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="h-8" />
    </div>
  );
}
