/**
 * ExportSheet — self-contained export action sheet
 * Triggered by the Export button in DetailInfo; slides up from the bottom.
 * Options: Last Sale CSV | All Sales CSV | Date Range CSV | Export PDF (placeholder)
 */

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Clock, CalendarRange, FileSpreadsheet, X, ExternalLink, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { AuditEntry } from '../lib/db';
import { cn, tint } from '../lib/utils';
import { t } from '../lib/lang';

// ── CSV helpers ────────────────────────────────────────────────────────────

function buildSaleRows(entries: AuditEntry[]) {
  const rows: string[][] = [
    [t('Timestamp'), t('Batch ID'), t('Rep'), t('Variant'), t('Qty'), t('Unit Price'), t('Line Total')],
  ];
  for (const e of entries) {
    if (e.action !== 'tally_confirmed') continue;
    const items = e.newValue as Array<{
      variantName?: string; qty: number; unitPrice: number;
    }> | undefined;
    if (!items) continue;
    for (const i of items) {
      rows.push([
        e.timestamp,
        e.entityId,
        e.actorName,
        i.variantName ?? '',
        String(i.qty),
        i.unitPrice.toFixed(2),
        (i.qty * i.unitPrice).toFixed(2),
      ]);
    }
  }
  return rows;
}

function downloadCSV(rows: string[][], filename: string) {
  if (rows.length <= 1) { toast.warning(t('No sales data to export')); return; }
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  toast.success(t('Exported: {name}', { name: filename }));
}

// ── Date range picker ──────────────────────────────────────────────────────

interface DateRangePickerProps {
  onExport: (from: string, to: string) => void;
  onBack: () => void;
}

function DateRangePicker({ onExport, onBack }: DateRangePickerProps) {
  const today = new Date().toISOString().split('T')[0];
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-1">
        <button onClick={onBack} className="transition-colors text-xs"
          style={{ color: 'var(--muted-foreground)' }}>
          {t('← Back')}
        </button>
        <span className="text-sm font-bold" style={{ color: 'var(--card-foreground)' }}>
          {t('Select Date Range')}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
            style={{ color: 'var(--muted-foreground)' }}>{t('From')}</label>
          <input
            type="date"
            value={from}
            max={to}
            onChange={e => setFrom(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none"
            style={{ background: 'var(--input)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
            style={{ color: 'var(--muted-foreground)' }}>{t('To')}</label>
          <input
            type="date"
            value={to}
            min={from}
            max={today}
            onChange={e => setTo(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none"
            style={{ background: 'var(--input)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          />
        </div>
      </div>

      <button
        onClick={() => onExport(from, to)}
        className="w-full py-3 rounded-xl text-sm font-bold text-[color:var(--nb-on)] flex items-center justify-center gap-2"
        style={{ background: 'var(--mp-primary-fill)' }}>
        <Download size={14} /> {t('Export CSV')}
      </button>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────

interface ExportSheetProps {
  /** Confirmed, not undone sales, newest first */
  auditEntries: AuditEntry[];
}

type View = 'menu' | 'daterange';

export function ExportButton({ auditEntries }: ExportSheetProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('menu');

  function close() { setOpen(false); setTimeout(() => setView('menu'), 300); }

  useEffect(() => {
    if (open) { document.body.style.overflow = 'hidden'; }
    else { document.body.style.overflow = ''; }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  // ── Export actions ───────────────────────────────────────────────────────

  function exportLastSale() {
    const last = auditEntries.find(e => e.action === 'tally_confirmed');
    if (!last) { toast.warning(t('No sales found')); return; }
    const rows = buildSaleRows([last]);
    const date = new Date(last.timestamp).toISOString().split('T')[0];
    downloadCSV(rows, `merchpad-last-sale-${date}.csv`);
    close();
  }

  function exportAllSales() {
    const sales = auditEntries.filter(e => e.action === 'tally_confirmed');
    const rows = buildSaleRows(sales);
    downloadCSV(rows, `merchpad-all-sales-${new Date().toISOString().split('T')[0]}.csv`);
    close();
  }

  function exportDateRange(from: string, to: string) {
    // With a time, a date is read in the phone's time zone; without one, as UTC
    const fromDate = new Date(`${from}T00:00:00`);
    const toDate = new Date(`${to}T23:59:59.999`);
    const filtered = auditEntries.filter(e => {
      if (e.action !== 'tally_confirmed') return false;
      const d = new Date(e.timestamp);
      return d >= fromDate && d <= toDate;
    });
    const rows = buildSaleRows(filtered);
    downloadCSV(rows, `merchpad-sales-${from}-to-${to}.csv`);
    close();
  }

  const MENU_ITEMS = [
    {
      id: 'last',
      icon: Clock,
      label: t('Export Last Sale'),
      sub: t('Most recent confirmed batch'),
      color: 'var(--mp-accent)',
      action: () => exportLastSale(),
    },
    {
      id: 'all',
      icon: FileSpreadsheet,
      label: t('Export All Sales'),
      sub: t('Every confirmed batch as CSV'),
      color: 'var(--mp-ok)',
      action: () => exportAllSales(),
    },
    {
      id: 'range',
      icon: CalendarRange,
      label: t('Export Date Range'),
      sub: t('Pick a custom date range'),
      color: 'var(--mp-cyan)',
      action: () => setView('daterange'),
      chevron: true,
    },
    {
      id: 'pdf',
      icon: FileText,
      label: t('Export PDF'),
      sub: t('Requires Moshly Hub — coming soon'),
      color: 'var(--mp-warn)',
      disabled: true,
      badge: 'Hub',
      action: () => toast.info(t('PDF export is available with a Moshly Hub plan')),
    },
  ];

  return (
    <>
      {/* Trigger button */}
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
        style={{ color: 'var(--muted-foreground)', border: '1px solid var(--border)' }}>
        <Download size={13} /> {t('Export')}
      </button>

      {/* Backdrop + centered dialog — rendered via portal to escape overflow contexts */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center px-4"
          style={{ background: 'color-mix(in srgb, var(--nb-paper) 75%, transparent)', backdropFilter: 'blur(6px)' }}
          onClick={close}>
          <div
            className={cn(
              'w-full transition-all duration-200 ease-out',
              open ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
            )}
            style={{ maxWidth: 420 }}
            onClick={e => e.stopPropagation()}>
            <div className="rounded-2xl overflow-hidden"
              style={{ background: 'var(--card)', border: '1px solid var(--border)', boxShadow: '0 24px 64px rgba(0,0,0,0.4)' }}>

              {/* Header */}
              <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b"
                style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-center gap-2">
                  <Download size={15} className="text-[color:var(--mp-accent)]" />
                  <span className="text-sm font-bold" style={{ color: 'var(--card-foreground)' }}>{t('Export')}</span>
                </div>
                <button onClick={close} className="p-1" style={{ color: 'var(--muted-foreground)' }}>
                  <X size={15} />
                </button>
              </div>

              <div className="p-4">
                {view === 'menu' && (
                  <div className="space-y-1">
                    {MENU_ITEMS.map(item => (
                      <button
                        key={item.id}
                        onClick={item.action}
                        disabled={item.disabled}
                        className={cn(
                          'w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition-all',
                          item.disabled ? 'opacity-50 cursor-not-allowed' : 'active:scale-[0.98]'
                        )}
                        style={item.disabled ? undefined : { ['--hover-bg' as string]: 'var(--input)' }}
                        onMouseEnter={e => { if (!item.disabled) (e.currentTarget as HTMLElement).style.background = 'var(--input)'; }}
                        onMouseLeave={e => { if (!item.disabled) (e.currentTarget as HTMLElement).style.background = ''; }}>
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                          style={{ background: `${tint(item.color, 8)}` }}>
                          <item.icon size={16} style={{ color: item.color }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold" style={{ color: 'var(--card-foreground)' }}>
                              {item.label}
                            </p>
                            {item.badge && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold"
                                style={{ background: 'color-mix(in srgb, var(--mp-warn) 15%, transparent)', color: 'var(--mp-warn)', border: '1px solid color-mix(in srgb, var(--mp-warn) 25%, transparent)' }}>
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>{item.sub}</p>
                        </div>
                        {item.chevron && <ChevronRight size={14} style={{ color: 'var(--muted-foreground)' }} className="flex-shrink-0" />}
                        {item.disabled && <ExternalLink size={12} style={{ color: 'var(--muted-foreground)' }} className="flex-shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}

                {view === 'daterange' && (
                  <DateRangePicker
                    onExport={exportDateRange}
                    onBack={() => setView('menu')}
                  />
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
