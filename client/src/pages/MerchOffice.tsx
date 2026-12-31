/**
 * Merch Office — pre-show preparation screen
 * Design: "Neon Ledger" — dark glass cards, Moshly accent colors
 * Features: items editor, show selector, stats summary, past registers
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'wouter';
import { v4 as uuidv4 } from 'uuid';
import { Plus, Minus, Trash2, Edit2, ChevronDown, ChevronUp, Package, Calendar, TrendingUp, X, Check, Zap, Store, ArrowRightLeft, Warehouse, Truck, Sliders, Phone, Mail, UserCheck, UserX, ShoppingBag, Clock, DollarSign, Pencil, Download, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { useProjects } from '../contexts/ProjectContext';
import { Product, Show, TeamMember, StockAdjustment, getDB } from '../lib/db';
import { cn } from '../lib/utils';
import { fetchLibrary } from '../lib/library';
import { openMoshlyLoad } from '../lib/moshlyLoad';
import { changedInMoshly, keepCopy, saveToMoshly, selectedShowKey } from '../lib/showInMoshly';
import { StockFixSheet, AddPlaceSheet, ProductMenu, StockHistory, placeStock, StockPlace } from '../components/ProductStock';
import { SpeedRabbit } from '../components/SpeedRabbit';
import { RightDrawer } from '../components/RightDrawer';
import TeamSection from '../components/TeamSection';
import { Switch } from '../components/ui/switch';
import { dateText, lang, locale, t } from '../lib/lang';

// ── Helpers ────────────────────────────────────────────────────────────────

function formatCurrency(n: number, currency = 'EUR') {
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';
  return `${symbol}${n.toFixed(2)}`;
}

function formatDate(d: string) {
  // A date without a time is read as UTC, so it must be written as UTC too
  return dateText(d, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}


// ── Show Selector ──────────────────────────────────────────────────────────

interface ShowSelectorProps {
  shows: Show[];
  selectedShowId: string;
  onSelect: (id: string) => void;
  onNewShow: () => void;
  onEdit: (s: Show) => void;
  onDelete: (id: string) => void;
  /** Show linked to the running sale session, if any — selection is locked to it */
  liveShowId?: string;
}

function ShowSelector({ shows, selectedShowId, onSelect, onNewShow, onEdit, onDelete, liveShowId }: ShowSelectorProps) {
  const [open, setOpen] = useState(false);
  const selected = shows.find(s => s.id === selectedShowId);
  // Active/selected show first, then the rest from most recent to oldest
  const ordered = useMemo(() => [...shows].sort((a, b) => {
    if (a.id === selectedShowId) return -1;
    if (b.id === selectedShowId) return 1;
    return (b.date ?? '').localeCompare(a.date ?? '');
  }), [shows, selectedShowId]);

  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 rounded-xl text-left transition-colors"
        style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
        <div className="flex items-center gap-3 flex-1">
          <Calendar size={16} className="text-primary" />
          {selected ? (
            <div className="flex items-center justify-between flex-1">
              <div>
                <p className="text-sm font-semibold text-foreground">{selected.name}</p>
                <p className="text-xs text-muted-foreground">{selected.venue} · {formatDate(selected.date)}</p>
              </div>
              {liveShowId === selected.id && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30 uppercase tracking-tighter mr-2">
                  {t('Active Sale')}
                </span>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('Select a show')}</p>
          )}
        </div>
        {open ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
      </button>

      {open && (
        <div className="absolute top-full left-0 right-0 mt-1 rounded-xl overflow-hidden z-10 shadow-2xl"
          style={{ background: 'var(--popover)', border: '1px solid var(--border)' }}>
          <div className="max-h-60 overflow-y-auto">
            {ordered.map(s => (
              <div key={s.id} onClick={() => {
                  if (liveShowId && s.id !== liveShowId) { toast.error(t('End the current sale to switch show')); return; }
                  onSelect(s.id); setOpen(false);
                }}
                className={cn('w-full flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-accent/10 transition-colors',
                  s.id === selectedShowId && 'bg-primary/10')}>
                <div className="flex-1 min-w-0 mr-2 flex items-center gap-2">
                  <Check size={14} className={cn('flex-shrink-0 text-primary', s.id !== selectedShowId && 'invisible')} />
                  <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.venue} · {formatDate(s.date)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={(e) => { e.stopPropagation(); onEdit(s); }} 
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors" title={t('Edit')}>
                    <Pencil size={14} />
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); onDelete(s.id); }} 
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors" title={t('Delete')}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button onClick={() => { onNewShow(); setOpen(false); }}
            className="w-full flex items-center gap-2 px-4 py-3 text-sm text-primary hover:bg-accent/10 transition-colors border-t border-border">
            <Plus size={14} /> {t('New Show')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── New Show Modal ─────────────────────────────────────────────────────────

function NewShowModal({ projectId, initialShow, onSave, onExisting, onClose }: {
  projectId: string; initialShow?: Show; onSave: (s: Show, message?: string) => void; onExisting: (id: string) => void; onClose: () => void;
}) {
  const { activeProject } = useProjects();
  const [id, setId] = useState(() => initialShow?.id ?? uuidv4());
  const [name, setName] = useState(initialShow?.name ?? '');
  const [venue, setVenue] = useState(initialShow?.venue ?? '');
  const [city, setCity] = useState(initialShow?.city ?? '');
  const [date, setDate] = useState(initialShow?.date ?? new Date().toISOString().split('T')[0]);

  /** Fills the form with a copy; nothing is kept until it is saved. It keeps the show's id in Moshly. */
  async function loadFromMoshly() {
    const pick = await openMoshlyLoad({ lang, load: fetchLibrary });
    if (!pick) return;
    if (!pick.show) { setName(pick.project.name); return; }
    const here = await (await getDB()).get('shows', pick.show.id);
    if (here?.projectId === projectId) { onExisting(here.id); return; }
    // Already in another MerchPad project: this one is a copy of its own
    setId(here ? uuidv4() : pick.show.id);
    if (!here) keepCopy(pick.show);
    setName(pick.show.title);
    setVenue(pick.show.location);
    setCity('');
    setDate(pick.show.date);
  }

  function readForm(): Show | null {
    if (!name.trim() || !venue.trim() || !date) { toast.error(t('Name, venue and date required')); return null; }
    return {
      id,
      projectId,
      name: name.trim(),
      venue: venue.trim(),
      city: city.trim() || undefined,
      date,
      status: initialShow?.status ?? 'upcoming',
      createdAt: initialShow?.createdAt ?? new Date().toISOString(),
    };
  }

  function handleSave() {
    const show = readForm();
    if (show) onSave(show);
  }

  /** So that the other tools can load it. What was typed here is saved too. */
  async function handleSaveToMoshly() {
    const show = readForm();
    if (show && await saveToMoshly(show, activeProject?.name)) onSave(show, t('Show saved to Moshly'));
  }

  return (
    <RightDrawer open={true} onClose={onClose} title={initialShow ? t('Edit Show') : t('New Show')}>
      <div className="min-h-0 overflow-y-auto p-3 space-y-4">
        {!initialShow && (
          <button type="button" onClick={() => void loadFromMoshly()} className="m-btn w-full">{t('Load from Moshly')}</button>
        )}
        {initialShow && (
          <button type="button" onClick={() => void handleSaveToMoshly()} className="m-btn w-full">{t('Save to Moshly')}</button>
        )}
        {[
          { label: t('Show Name'), val: name, set: setName, ph: 'Summer Tour 2026' },
          { label: t('Venue'), val: venue, set: setVenue, ph: 'Altice Arena' },
          { label: t('City'), val: city, set: setCity, ph: 'Lisbon' },
        ].map(({ label, val, set, ph }) => (
          <div key={label}>
            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{label}</label>
            <input value={val} onChange={e => set(e.target.value)} placeholder={ph}
              className="w-full px-3 py-2 rounded-lg text-sm text-foreground bg-background border border-border focus:border-primary focus:outline-none" />
          </div>
        ))}
        <div>
          <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Date')}</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-sm text-foreground bg-background border border-border focus:border-primary focus:outline-none" />
        </div>
      </div>
      <div className="flex gap-2 p-3 border-t border-border flex-shrink-0">
        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground" style={{ border: '1px solid var(--border)' }}>{t('Cancel')}</button>
        <button onClick={handleSave} className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary">
          {initialShow ? t('Update Show') : t('Save Show')}
        </button>
      </div>
    </RightDrawer>
  );
}

// ── Typed number field (next to the − / + steppers) ───────────────────────
// Keeps its own text while typing (so "-" or an empty field are allowed) and reports a
// clamped whole number on every change.
function NumberField({ value, min, max, onChange, signed = false, className, label }: {
  value: number; min?: number; max?: number; onChange: (n: number) => void;
  signed?: boolean; className?: string; label: string;
}) {
  const shown = signed && value > 0 ? `+${value}` : String(value);
  const [text, setText] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <input
      type="text" inputMode={signed ? 'text' : 'numeric'} enterKeyHint="done" aria-label={label}
      value={text ?? shown}
      onFocus={e => { setText(value === 0 && signed ? '' : String(value)); requestAnimationFrame(() => e.target.select()); }}
      onChange={e => {
        const t = e.target.value.replace(/[^0-9+-]/g, '');
        setText(t);
        const n = parseInt(t, 10);
        if (!Number.isNaN(n)) onChange(clamp(n));
        else if (t === '') onChange(clamp(0));
      }}
      onBlur={() => setText(null)}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={cn('mp-num-field h-10 rounded-lg text-center text-sm font-black mp-mono outline-none', className)}
      style={{ background: 'var(--card)', border: '1px solid var(--border)' }}
    />
  );
}

// ── Start Sale Modal ───────────────────────────────────────────────────────

function StartSaleModal({ showId, onStart, onClose }: { showId: string; onStart: (repName: string, stand?: string) => void; onClose: () => void }) {
  const { state } = useMerchPad();
  const [repName, setRepName] = useState(state.repName);
  const [stand, setStand] = useState('');

  return (
    <RightDrawer open={true} onClose={onClose} title={t('Start Sale Session')}>
      <div className="min-h-0 overflow-y-auto p-3 space-y-4">
        <p className="text-sm text-muted-foreground">{t('This will snapshot the current stock for your stand. Stock stroke colors will reflect this allocation.')}</p>
        <div>
          <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Your Name')}</label>
          <input value={repName} onChange={e => setRepName(e.target.value)} placeholder="João"
            className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder:text-[color:var(--nb-muted)] outline-none"
            style={{ background: 'color-mix(in srgb, var(--nb-ink) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 20%, transparent)' }}
            autoFocus />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Stand / Location (optional)')}</label>
          <input value={stand} onChange={e => setStand(e.target.value)} placeholder={t('Stand A')}
            className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder:text-[color:var(--nb-muted)] outline-none"
            style={{ background: 'color-mix(in srgb, var(--nb-ink) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 20%, transparent)' }} />
        </div>
      </div>
      <div className="flex gap-2 p-3 border-t border-border flex-shrink-0">
        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground" style={{ border: '1px solid var(--border)' }}>{t('Cancel')}</button>
        <button onClick={() => { if (!repName.trim()) { toast.error(t('Name required')); return; } onStart(repName.trim(), stand.trim() || undefined); }}
          className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary flex items-center justify-center gap-2">
          <Store size={14} /> {t('Start Sale')}
        </button>
      </div>
    </RightDrawer>
  );
}

// ── Main Screen ────────────────────────────────────────────────────────────


// ── Past Shows Section ────────────────────────────────────────────────────
interface PastShowsSectionProps {
  shows: Show[];
  symbol: string;
  projectId: string;
  secPastShows: boolean;
  setSecPastShows: (v: (prev: boolean) => boolean) => void;
  expandedPastShow: string | null;
  setExpandedPastShow: (id: string | null) => void;
  pastShowStats: Record<string, { sessions: number; items: number; revenue: number }>;
  setPastShowStats: React.Dispatch<React.SetStateAction<Record<string, { sessions: number; items: number; revenue: number }>>>;
  onDelete: (showId: string) => Promise<void>;
}

async function downloadShowReport(show: Show) {
  const db = await getDB();
  const batches = await db.getAllFromIndex('tallyBatches', 'by-project', show.projectId);
  const showBatches = batches.filter(b => b.showId === show.id && b.status !== 'voided');
  const rows: string[][] = [[t('Date'), t('Rep'), t('Item'), t('Qty'), t('Unit Price'), t('Subtotal'), t('Sale Total'), t('Shortfall Type')]];
  for (const batch of showBatches) {
    for (const item of batch.items) {
      rows.push([
        new Date(batch.confirmedAt).toLocaleString(lang === 'pt' ? locale : undefined),
        batch.repName,
        item.variantName,
        String(item.qty),
        item.unitPrice.toFixed(2),
        (item.qty * item.unitPrice).toFixed(2),
        batch.totalPrice.toFixed(2),
        batch.shortfallType ?? '',
      ]);
    }
  }
  const csv = rows.map(r => r.map(v => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${show.name.replace(/\s+/g, '_')}_${show.date}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function PastShowsSection({ shows, symbol, projectId, secPastShows, setSecPastShows, expandedPastShow, setExpandedPastShow, pastShowStats, setPastShowStats, onDelete }: PastShowsSectionProps) {
  useEffect(() => {
    if (!shows.length) return;
    async function loadStats() {
      const db = await getDB();
      const allBatches = await db.getAllFromIndex('tallyBatches', 'by-project', projectId);
      const allSessions = await db.getAllFromIndex('sessions', 'by-project', projectId);
      const stats: Record<string, { sessions: number; items: number; revenue: number }> = {};
      for (const show of shows) {
        const showBatches = allBatches.filter(b => b.showId === show.id && b.status !== 'voided');
        const showSessions = allSessions.filter(s => s.showId === show.id);
        stats[show.id] = {
          sessions: showSessions.length,
          items: showBatches.reduce((s, b) => s + b.totalItems, 0),
          revenue: showBatches.reduce((s, b) => s + b.totalPrice, 0),
        };
      }
      setPastShowStats(stats);
    }
    loadStats();
  }, [shows, projectId, setPastShowStats]);

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <button onClick={() => setSecPastShows(v => !v)} className="flex items-center gap-1.5 group">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('Past Shows')}</p>
          <span className="text-[color:var(--nb-muted)] group-hover:text-[color:var(--nb-muted)] transition-colors">{secPastShows ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}</span>
        </button>
        {shows.length > 0 && <span className="text-[10px] text-[color:var(--nb-muted)]">{t(shows.length === 1 ? '1 show' : '{n} shows', { n: shows.length })}</span>}
      </div>
      {secPastShows && (
        <div className="space-y-2">
          {shows.length === 0 ? (
            <div className="mp-card p-6 text-center">
              <Calendar size={24} className="text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-semibold text-muted-foreground">{t('No past shows yet')}</p>
              <p className="text-xs text-muted-foreground/60 mt-1">{t('Archived shows will appear here with sales reports')}</p>
            </div>
          ) : shows.map(show => {
            const isExpanded = expandedPastShow === show.id;
            const stats = pastShowStats[show.id];
            return (
              <div key={show.id} className="mp-card overflow-hidden">
                {/* Header row — div[role=button] to avoid nested button */}
                <div className="p-3 flex items-center justify-between">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedPastShow(isExpanded ? null : show.id)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedPastShow(isExpanded ? null : show.id); } }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                  >
                    <span className="text-[color:var(--nb-muted)] flex-shrink-0">{isExpanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}</span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{show.name}</p>
                      <p className="text-xs text-[color:var(--nb-muted)] truncate">{show.venue}{show.city ? ` · ${show.city}` : ''} · {show.date}</p>
                    </div>
                    {!isExpanded && stats && (
                      <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                        <span className="text-xs font-bold mp-mono text-green-400">{symbol}{stats.revenue.toFixed(0)}</span>
                        <span className="text-xs text-[color:var(--nb-muted)]">{t(stats.items === 1 ? '1 item' : '{n} items', { n: stats.items })}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                    <button
                      onClick={() => downloadShowReport(show)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 transition-colors"
                      style={{ border: '1px solid color-mix(in srgb, var(--mp-accent) 25%, transparent)' }}
                      title={t('Download CSV report')}>
                      <Download size={13} />
                    </button>
                    <button
                      onClick={() => onDelete(show.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-[color:var(--mp-danger)] hover:bg-[color:color-mix(in_srgb,_var(--mp-danger)_12%,_transparent)] transition-colors"
                      style={{ border: '1px solid color-mix(in srgb, var(--mp-danger) 25%, transparent)' }}
                      title={t('Permanently delete show')}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {/* Expanded stats */}
                {isExpanded && (
                  <div className="border-t border-[color:var(--nb-line)] p-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg p-2 text-center" style={{ background: 'var(--muted)' }}>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{t('Sessions')}</p>
                        <p className="text-base font-black mp-mono text-foreground">{stats?.sessions ?? '—'}</p>
                      </div>
                      <div className="rounded-lg p-2 text-center" style={{ background: 'var(--muted)' }}>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{t('Items')}</p>
                        <p className="text-base font-black mp-mono text-foreground">{stats?.items ?? '—'}</p>
                      </div>
                      <div className="rounded-lg p-2 text-center" style={{ background: 'var(--muted)' }}>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{t('Revenue')}</p>
                        <p className="text-base font-black mp-mono text-green-500">{symbol}{stats?.revenue.toFixed(0) ?? '—'}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => downloadShowReport(show)}
                      className="mt-3 w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                      style={{ border: '1px solid color-mix(in srgb, var(--mp-accent) 20%, transparent)' }}>
                      <Download size={12} /> {t('Download Report CSV')}
                    </button>
                    <p className="text-[10px] text-[color:var(--nb-muted)] mt-2 text-center">{t('Trash icon permanently removes this show and all its data')}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MerchOffice() {
  const [, navigate] = useLocation();
  const { state, saveProduct, deleteProduct, saveShow, deleteShow, startSession, startOneOffSession, transferStock, saveTeamMember, deleteTeamMember, getTeamMemberStats } = useMerchPad();
  const { activeProject } = useProjects();
  const projectId = activeProject?.id ?? 'default';
  const { products, shows, activeSession, isLoading, settings } = state;
  const currency = settings.currency ?? 'EUR';
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';

  // Selected show survives navigation (persisted per project); a running session always wins
  const showKey = selectedShowKey(projectId);
  const [pickedShowId, setPickedShowId] = useState<string>(() => {
    try { return localStorage.getItem(showKey) ?? ''; } catch { return ''; }
  });
  const liveShowId = activeSession && activeSession.showId !== 'oneoff' ? activeSession.showId : undefined;
  const selectedShowId = liveShowId
    ?? (shows.some(s => s.id === pickedShowId) ? pickedShowId : (shows.find(s => s.status === 'upcoming')?.id ?? shows[0]?.id ?? ''));
  useEffect(() => {
    try { setPickedShowId(localStorage.getItem(showKey) ?? ''); } catch { setPickedShowId(''); }
  }, [showKey]);
  function setSelectedShowId(id: string) {
    setPickedShowId(id);
    try { if (id) localStorage.setItem(showKey, id); else localStorage.removeItem(showKey); } catch { /* ignore */ }
  }
  // The picked show may have changed in Moshly since this phone last looked
  const saveShowRef = useRef(saveShow);
  saveShowRef.current = saveShow;
  useEffect(() => {
    const show = shows.find(s => s.id === selectedShowId);
    if (isLoading || !show) return;
    let open = true;
    changedInMoshly(show, () => open)
      .then(async (updated) => {
        if (!updated) return;
        await saveShowRef.current(updated);
        toast.success(t('Show updated'));
      })
      .catch((err) => console.warn('[MerchPad] Could not check the show in Moshly:', err));
    return () => { open = false; };
  }, [selectedShowId, isLoading]);
  const [editingShow, setEditingShow] = useState<Show | 'new' | null>(null);
  const [confirmDeleteShowId, setConfirmDeleteShowId] = useState<string | null>(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [confirmSuspendProductId, setConfirmSuspendProductId] = useState<string | null>(null);
  const [showStartSale, setShowStartSale] = useState(false);
  /** Start Sale was tapped with no shows yet: once one is added, the sale goes on */
  const startAfterShow = useRef(false);
  function startSale() {
    // One is always selected when there are any
    if (selectedShowId) { setShowStartSale(true); return; }
    startAfterShow.current = true;
    setEditingShow('new');
  }
  function pickNewShow(id: string) {
    setSelectedShowId(id);
    if (startAfterShow.current) setShowStartSale(true);
    startAfterShow.current = false;
  }
  const [showOneOff, setShowOneOff] = useState(false);
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  // Inline transfer panel state — one product open at a time
  const [transferProductId, setTransferProductId] = useState<string | null>(null);
  const [transferDeltas, setTransferDeltas] = useState<Record<string, number>>({});
  // Correcting one count (bottom sheet) and creating the warehouse
  const [fixing, setFixing] = useState<{ productId: string; variantId: string; variantName: string; place: StockPlace; current: number } | null>(null);
  const [addingPlace, setAddingPlace] = useState(false);
  const hasWarehouse = settings.warehouseEnabled;
  const warehouseName = settings.warehouseName || t('Warehouse');
  // Collapsible section state (all open by default)
  const [secShow, setSecShow] = useState(true);
  const [secProducts, setSecProducts] = useState(true);
  const [secPastShows, setSecPastShows] = useState(true);
  const [expandedPastShow, setExpandedPastShow] = useState<string | null>(null);
  const [pastShowStats, setPastShowStats] = useState<Record<string, { sessions: number; items: number; revenue: number }>>({});
  const [secTeam, setSecTeam] = useState(true);
  // Team member drawer
  const [editingMember, setEditingMember] = useState<TeamMember | 'new' | null>(null);
  const [memberForm, setMemberForm] = useState({ name: '', phone: '', email: '', active: true });
  const [memberStats, setMemberStats] = useState<{ shifts: number; hoursWorked: number; totalItems: number; totalRevenue: number } | null>(null);
  const [confirmDeleteMember, setConfirmDeleteMember] = useState<string | null>(null);
  function openTransferPanel(productId: string, variants: typeof products[0]['variants']) {
    setTransferProductId(productId);
    const initialDeltas: Record<string, number> = {};
    variants.forEach(v => { initialDeltas[v.id] = 0; });
    setTransferDeltas(initialDeltas);
  }

  function closeTransferPanel() {
    setTransferProductId(null);
    setTransferDeltas({});
  }

  function adjustTransferDelta(variantId: string, warehouseStock: number, roadStock: number, direction: 1 | -1) {
    setTransferDeltas(prev => {
      const current = prev[variantId] ?? 0;
      const next = current + direction;
      if (next > warehouseStock) return prev;   // can't move more than WH has
      if (next < -roadStock) return prev;        // can't move more than Road has
      return { ...prev, [variantId]: next };
    });
  }

  const movingStock = useRef(false); // a double tap must not move the units twice
  async function confirmTransfer(product: typeof products[0]) {
    if (movingStock.current) return;
    const variantsWithDeltas = product.variants.filter(v => (transferDeltas[v.id] ?? 0) !== 0);
    if (variantsWithDeltas.length === 0) { toast(t('No units to transfer')); return; }
    movingStock.current = true;
    try {
      for (const variant of variantsWithDeltas) {
        const delta = transferDeltas[variant.id];
        const direction = delta > 0 ? 'to_road' : 'to_warehouse';
        await transferStock(variant.id, product.id, variant.name, direction, Math.abs(delta));
      }
      toast.success(t('Stock transferred'));
      closeTransferPanel();
    } finally {
      setTimeout(() => { movingStock.current = false; }, 300); // once the panel is off the screen
    }
  }



  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground">{t('Loading MerchPad…')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full animate-fade-in">
      {/* Hero header */}
      <div className="relative overflow-hidden px-4 pt-4 pb-3" style={{ minHeight: 120 }}>
        <div className="absolute inset-0 opacity-[0.06] pointer-events-none text-foreground" aria-hidden="true">
          <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="merch-bg-pattern" x="0" y="0" width="80" height="80" patternUnits="userSpaceOnUse">
                {/* t-shirt */}
                <path d="M6 10 L2 18 L9 20 L9 32 L21 32 L21 20 L28 18 L24 10 C21 14 15 14 11 10 Z" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round"/>
                {/* vinyl */}
                <circle cx="62" cy="25" r="9" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                <circle cx="62" cy="25" r="3" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                {/* tote bag */}
                <path d="M34 56 L32 70 L48 70 L46 56 Z M37 56 Q37 51 40 51 Q43 51 43 56" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" strokeLinecap="round"/>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#merch-bg-pattern)"/>
          </svg>
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-background pointer-events-none" />
        <div className="relative z-10">
          <p className="text-xs font-semibold text-primary uppercase tracking-widest mb-1 opacity-80 truncate">{t('Merch Office')}{activeProject ? ` · ${activeProject.name}` : ''}</p>
          <h1 className="m-title">
            {t('Pre-Show Prep')}
          </h1>
        </div>
      </div>

      <div className="relative z-10 px-4 space-y-[34px] -mt-2">
        {/* Show selector */}
        <div>
          <button onClick={() => setSecShow(v => !v)} className="flex items-center justify-between w-full mb-1 group">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('Show')}</p>
            <span className="text-[color:var(--nb-muted)] group-hover:text-[color:var(--nb-muted)] transition-colors">{secShow ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}</span>
          </button>
          {secShow && <ShowSelector
            shows={shows}
            selectedShowId={selectedShowId}
            onSelect={setSelectedShowId}
            onNewShow={() => setEditingShow('new')}
            onEdit={setEditingShow}
            onDelete={setConfirmDeleteShowId}
            liveShowId={liveShowId}
          />}
        </div>

        {/* Start Sale CTA */}
        {!activeSession ? (
          <div className="flex gap-2">
            <button
              onClick={startSale}
              className="flex-1 py-4 rounded-2xl text-base font-black text-[color:var(--nb-on)] mp-btn-primary flex items-center justify-center gap-2"
              style={{ boxShadow: '0 0 24px color-mix(in srgb, var(--mp-accent) 30%, transparent)' }}>
              <Store size={18} />
              {t('Start Sale Session')}
            </button>
            <button
              onClick={() => setShowOneOff(true)}
              className="py-3.5 px-3.5 rounded-2xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
              style={{ background: 'var(--mp-warn-fill)' }}
              title={t('OneOff Sale')}>
              <SpeedRabbit size={16} />
              <span>{t('OneOff Sale')}</span>
            </button>
          </div>
        ) : (
          <div className="rounded-2xl p-4 flex items-center justify-between"
            style={{ background: 'color-mix(in srgb, var(--mp-accent) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-accent) 30%, transparent)' }}>
            <div>
              <p className="text-sm font-bold text-[color:var(--mp-accent)]">{t('Session Active')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{activeSession.repName}{activeSession.standName ? ` · ${activeSession.standName}` : ''}</p>
              {(() => {
                const activeShow = shows.find(s => s.id === activeSession.showId);
                return activeShow ? (
                  <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'color-mix(in srgb, var(--mp-accent) 70%, transparent)' }}>
                    <Calendar size={10} />{activeShow.name} · {activeShow.venue}
                  </p>
                ) : null;
              })()}
            </div>
            <button onClick={() => navigate('/tally')}
              className="px-4 py-2 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary flex items-center gap-1.5">
              <Zap size={14} /> {t('Go to Tally')}
            </button>
          </div>
        )}

        {/* Products */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <button onClick={() => setSecProducts(v => !v)} className="flex items-center gap-1.5 group">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t('Products')} {products.length > 0 && <span className="font-normal normal-case">({t(products.length === 1 ? '1 item' : '{n} items', { n: products.length })})</span>}
              </p>
              <span className="text-[color:var(--nb-muted)] group-hover:text-[color:var(--nb-muted)] transition-colors">{secProducts ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}</span>
            </button>
            <button onClick={() => navigate('/new-product')}
              className="flex items-center gap-1 text-xs font-semibold text-[color:var(--mp-accent)] hover:text-[color:var(--mp-accent)] transition-colors">
              <Plus size={13} /> {t('Add Product')}
            </button>
          </div>

          {secProducts && <div className="space-y-2">
            {products.map(product => {
              const road = product.variants.reduce((s, v) => s + placeStock(v, 'road'), 0);
              const wh = product.variants.reduce((s, v) => s + placeStock(v, 'warehouse'), 0);
              const open = expandedProduct === product.id;
              const places: StockPlace[] = hasWarehouse ? ['road', 'warehouse'] : ['road'];
              return (
              <div key={product.id} className="mp-card">
                <button
                  onClick={() => setExpandedProduct(open ? null : product.id)}
                  aria-expanded={open}
                  className={cn("w-full flex items-center justify-between p-3", product.status === 'suspended' && "opacity-50 grayscale-[0.5]")}>
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0">
                      <Package size={14} className="text-primary" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-foreground">{product.name}</p>
                        {product.status === 'suspended' && (
                          <span className="flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-500/10 text-orange-500 border border-orange-500/20 uppercase tracking-tight">
                            <UserX size={8} /> {t('Suspended')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[color:var(--nb-muted)]">{t(product.variants.length === 1 ? '1 variant' : '{n} variants', { n: product.variants.length })}{product.tags?.length ? ` · ${product.tags.join(', ')}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-sm font-bold text-[color:var(--nb-ink)] mp-mono">
                      {hasWarehouse ? `${road} + ${wh}` : `${road}`}
                    </span>
                    {open ? <ChevronUp size={14} className="text-[color:var(--nb-muted)]" /> : <ChevronDown size={14} className="text-[color:var(--nb-muted)]" />}
                  </div>
                </button>

                {open && (
                  <div className="border-t-2 border-[color:var(--nb-line)] p-3 space-y-3">
                    {/* One number per variant and place: tap it to type the real count */}
                    <div className={cn(product.status === 'suspended' && "opacity-50 grayscale-[0.5]")}>
                      <div className="mp-stock-grid pb-1" style={{ gridTemplateColumns: `minmax(0,1fr) auto ${places.map(() => '76px').join(' ')}` }}>
                        <span className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">{t('Variant')}</span>
                        <span className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider text-right">{t('Price')}</span>
                        {places.map(pl => (
                          <span key={pl} className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wide text-center leading-tight break-words">{pl === 'road' ? t('Road') : warehouseName}</span>
                        ))}
                      </div>
                      {product.variants.map(variant => (
                        <div key={variant.id} className="mp-stock-grid mp-stock-row py-1.5" style={{ gridTemplateColumns: `minmax(0,1fr) auto ${places.map(() => '76px').join(' ')}` }}>
                          <span className="text-sm font-semibold text-foreground truncate">{variant.name}</span>
                          <span className="text-xs text-muted-foreground mp-mono text-right">{formatCurrency(variant.price, currency)}</span>
                          {places.map(pl => {
                            const n = placeStock(variant, pl);
                            const low = pl === 'road' && (n <= 0 || n / (variant.initialStock || 1) <= settings.stockThresholdRed);
                            return (
                              <button key={pl} type="button"
                                onClick={() => setFixing({ productId: product.id, variantId: variant.id, variantName: variant.name, place: pl, current: n })}
                                aria-label={t('{name} in {place}: {n}. Tap to correct', { name: variant.name, place: pl === 'road' ? t('Road') : warehouseName, n })}
                                className={cn('mp-count h-11 rounded-lg text-lg font-black mp-mono', pl !== 'road' && 'is-other', low && 'is-low')}>
                                {n}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                      <p className="text-xs text-[color:var(--nb-muted)] pt-2">{t('Tap a number to correct it.')}</p>
                    </div>

                    <div className="flex flex-wrap gap-2 items-center">
                      {hasWarehouse ? (
                        <>
                          <button
                            onClick={() => transferProductId === product.id ? closeTransferPanel() : openTransferPanel(product.id, product.variants)}
                            aria-expanded={transferProductId === product.id}
                            className="mp-btn-primary h-11 px-4 rounded-lg text-sm font-black flex items-center gap-1.5">
                            <ArrowRightLeft size={15} /> {t('Move stock')}
                          </button>
                          <button onClick={() => navigate('/stock')} className="mp-step h-11 px-4 rounded-lg text-sm font-bold">{t('Stock page →')}</button>
                        </>
                      ) : (
                        <button onClick={() => setAddingPlace(true)} className="mp-add-place h-11 px-4 rounded-lg text-sm font-bold">
                          {t('+ Add warehouse or other place')}
                        </button>
                      )}
                      <span className="flex-1" />
                      <ProductMenu
                        suspended={product.status === 'suspended'}
                        onEdit={() => navigate(`/edit-product?id=${product.id}`)}
                        onToggleSuspend={async () => {
                          if (product.status === 'suspended') {
                            await saveProduct({ ...product, status: 'active' as const, updatedAt: new Date().toISOString() });
                            toast.success(t('{name} activated', { name: product.name }));
                          } else setConfirmSuspendProductId(product.id);
                        }}
                        onDelete={() => setConfirmDeleteProductId(product.id)}
                      />
                    </div>

                    {/* Inline move panel */}
                    {transferProductId === product.id && (
                      <div className="border-t-2 border-[color:var(--nb-line)] pt-3 space-y-2 animate-fade-in">
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1">
                          {t('+ moves {place} → Road · − moves Road → {place}', { place: warehouseName })}
                        </p>
                        {product.variants.map(variant => {
                          const warehouseStock = variant.warehouseStock ?? 0;
                          const roadStock = variant.roadStock ?? variant.currentStock;
                          const delta = transferDeltas[variant.id] ?? 0;
                          return (
                            <div key={variant.id} className="flex items-center gap-2 py-1.5 px-2 rounded-lg"
                              style={{ background: 'var(--background)', border: '1px solid var(--border)' }}>
                              <span className="text-xs text-muted-foreground flex-1 truncate">{variant.name}</span>
                              <span className="text-xs font-bold mp-mono text-primary w-10 text-right flex-shrink-0">{warehouseStock}</span>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  onClick={() => adjustTransferDelta(variant.id, warehouseStock, roadStock, -1)}
                                  disabled={delta <= -roadStock} aria-label={t('Move one {name} off the road', { name: variant.name })}
                                  className="w-10 h-10 rounded-lg flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95"
                                  style={{ background: 'var(--muted)', border: '1px solid var(--border)' }}>
                                  <Minus size={16} className="text-muted-foreground" />
                                </button>
                                <NumberField value={delta} signed min={-roadStock} max={warehouseStock}
                                  label={t('Units to move for {name} (+ to road, − to {place})', { name: variant.name, place: warehouseName })}
                                  onChange={n => setTransferDeltas(prev => ({ ...prev, [variant.id]: n }))}
                                  className={cn('w-14', delta > 0 ? 'text-green-500' : delta < 0 ? 'text-amber-500' : 'text-muted-foreground')} />
                                <button
                                  onClick={() => adjustTransferDelta(variant.id, warehouseStock, roadStock, 1)}
                                  disabled={delta >= warehouseStock} aria-label={t('Move one {name} to the road', { name: variant.name })}
                                  className="w-10 h-10 rounded-lg flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95"
                                  style={{ background: 'var(--muted)', border: '1px solid var(--border)' }}>
                                  <Plus size={16} className="text-muted-foreground" />
                                </button>
                              </div>
                              <span className="text-xs font-bold mp-mono text-green-500 w-10 text-right flex-shrink-0">{roadStock}</span>
                            </div>
                          );
                        })}
                        <button
                          onClick={() => confirmTransfer(product)}
                          className="w-full h-11 rounded-lg text-sm font-black flex items-center justify-center gap-1.5 mp-btn-primary">
                          <ArrowRightLeft size={14} /> {t('Confirm move')}
                        </button>
                      </div>
                    )}

                    <div className="border-t-2 border-[color:var(--nb-line)] pt-3">
                      <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">{t('Recent changes')}</p>
                      <StockHistory variantIds={product.variants.map(v => v.id)} limit={5} />
                    </div>
                  </div>
                )}
              </div>
            );})}

            {!hasWarehouse && products.length > 0 && expandedProduct === null && (
              <button onClick={() => setAddingPlace(true)} className="mp-add-place w-full h-11 rounded-lg text-sm font-bold">
                {t('+ Add warehouse or other place')}
              </button>
            )}

            {products.length === 0 && (
              <div className="mp-card p-8 text-center">
                <Package size={32} className="text-[color:var(--nb-muted)] mx-auto mb-3" />
                <p className="text-sm font-semibold text-[color:var(--nb-muted)]">{t('No products yet')}</p>
                <p className="text-xs text-[color:var(--nb-muted)] mt-1">{t('Add your first product to get started')}</p>
              </div>
            )}
          </div>}
        </div>

        {/* Team */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <button onClick={() => setSecTeam(v => !v)} className="flex items-center gap-1.5 group">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('Team')}</p>
              <span className="text-xs text-[color:var(--nb-muted)] ml-1">{t('· {n} active', { n: state.teamMembers.filter(m => m.active).length })}</span>
              <span className="text-[color:var(--nb-muted)] group-hover:text-[color:var(--nb-muted)] transition-colors ml-1">{secTeam ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}</span>
            </button>
            <button
              onClick={() => { setEditingMember('new'); setMemberForm({ name: '', phone: '', email: '', active: true }); setMemberStats(null); }}
              className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors">
              <Plus size={13} /> {t('Add Member')}
            </button>
          </div>
          {secTeam && (
            <div className="space-y-4">
              {state.teamMembers.filter(m => m.active).length > 0
                ? <TeamSection />
                : <div className="mp-card p-6 text-center">
                    <ShoppingBag size={24} className="text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm font-semibold text-muted-foreground">{t('No active members')}</p>
                    <p className="text-xs text-muted-foreground/60 mt-1">{t('Add members to track personal sales stats')}</p>
                  </div>
              }
            </div>
          )}
        </div>

        {/* Past shows summary */}
        <PastShowsSection
          shows={shows.filter(s => s.status === 'completed' || s.status === 'archived')}
          symbol={symbol}
          projectId={projectId}
          secPastShows={secPastShows}
          setSecPastShows={setSecPastShows}
          expandedPastShow={expandedPastShow}
          setExpandedPastShow={setExpandedPastShow}
          pastShowStats={pastShowStats}
          setPastShowStats={setPastShowStats}
          onDelete={async (showId) => {
          setConfirmDeleteShowId(showId);
        }}
        />

        <div className="h-4" />
      </div>

      {/* Member Drawer */}
      {editingMember !== null && (
        <RightDrawer
          open={true}
          onClose={() => setEditingMember(null)}
          title={editingMember === 'new' ? t('New Team Member') : t('Edit Member')}
          subtitle={editingMember !== 'new' ? editingMember.name : t('Fill in the details below')}
        >
          <div className="min-h-0 overflow-y-auto">
            {/* Stats summary — only when editing existing member */}
            {editingMember !== 'new' && (
              <div className="px-4 pt-4 pb-2">
                {memberStats ? (
                  <div className="grid grid-cols-4 gap-2 mb-1">
                    {[
                      { label: t('Shifts'), value: String(memberStats.shifts), icon: <ShoppingBag size={11}/>, color: 'var(--mp-accent)' },
                      { label: t('Hours'), value: memberStats.hoursWorked > 0 ? memberStats.hoursWorked.toFixed(1) : '—', icon: <Clock size={11}/>, color: 'var(--mp-cyan)' },
                      { label: t('Items'), value: memberStats.totalItems > 0 ? String(memberStats.totalItems) : '—', icon: <TrendingUp size={11}/>, color: 'var(--mp-ok)' },
                      { label: t('Revenue'), value: memberStats.totalRevenue > 0 ? `${symbol}${Math.round(memberStats.totalRevenue)}` : '—', icon: <DollarSign size={11}/>, color: 'var(--mp-warn)' },
                    ].map(s => (
                      <div key={s.label} className="flex flex-col items-center justify-center py-2 rounded-lg gap-0.5"
                        style={{ background: 'var(--muted)', border: '1px solid var(--border)' }}>
                        <span style={{ color: s.color }}>{s.icon}</span>
                        <span className="text-sm font-black mp-mono" style={{ color: s.color }}>{s.value}</span>
                        <span className="text-[9px] text-muted-foreground uppercase tracking-wider">{s.label}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2 mb-1">
                    {[0,1,2,3].map(i => <div key={i} className="h-14 rounded-lg animate-pulse" style={{ background: 'var(--muted)' }} />)}
                  </div>
                )}
                {/* Outstanding debt row */}
                {(editingMember as TeamMember).totalDebt && (editingMember as TeamMember).totalDebt! > 0 ? (
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg mt-1"
                    style={{ background: 'color-mix(in srgb, var(--mp-danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-danger) 20%, transparent)' }}>
                    <span className="text-xs font-semibold text-[color:var(--mp-danger)]">{t('Outstanding Debt')}</span>
                    <span className="text-sm font-black mp-mono text-[color:var(--mp-danger)]">
                      −{symbol}{(editingMember as TeamMember).totalDebt!.toFixed(2)}
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            <div className="p-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('Name *')}</label>
                <input value={memberForm.name} onChange={e => setMemberForm(f => ({ ...f, name: e.target.value }))}
                  placeholder={t('Full name')} autoFocus
                  className="w-full px-3 py-2.5 rounded-xl text-sm text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-1 focus:ring-primary"
                  style={{ background: 'var(--input)', borderColor: 'var(--border)' }} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                  <Phone size={10} className="inline mr-1" />{t('Phone')}
                </label>
                <input value={memberForm.phone} onChange={e => setMemberForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="+1 555 000 0000" type="tel"
                  className="w-full px-3 py-2.5 rounded-xl text-sm text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-1 focus:ring-primary"
                  style={{ background: 'var(--input)', borderColor: 'var(--border)' }} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                  <Mail size={10} className="inline mr-1" />{t('Email')}
                </label>
                <input value={memberForm.email} onChange={e => setMemberForm(f => ({ ...f, email: e.target.value }))}
                  placeholder="name@example.com" type="email"
                  className="w-full px-3 py-2.5 rounded-xl text-sm text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-1 focus:ring-primary"
                  style={{ background: 'var(--input)', borderColor: 'var(--border)' }} />
              </div>
              <div className="flex items-center justify-between py-2 px-3 rounded-xl"
                style={{ background: 'var(--muted)', border: '1px solid var(--border)' }}>
                <div className="flex items-center gap-2">
                  {memberForm.active ? <UserCheck size={14} className="text-green-500" /> : <UserX size={14} className="text-muted-foreground" />}
                  <span className="text-sm text-foreground">{t('Active')}</span>
                  <span className="text-xs text-muted-foreground">{memberForm.active ? t('On roster') : t('Hidden')}</span>
                </div>
                <Switch
                  checked={memberForm.active}
                  onCheckedChange={val => setMemberForm(f => ({ ...f, active: val }))}
                />
              </div>
            </div>
          </div>

          <div className="flex gap-2 p-3 flex-shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
            {editingMember !== 'new' && (
              <button onClick={() => setConfirmDeleteMember(editingMember.id)}
                className="w-11 h-11 flex items-center justify-center rounded-xl text-destructive hover:bg-destructive/10 transition-colors"
                style={{ border: '1px solid var(--border)' }}>
                <Trash2 size={18} />
              </button>
            )}
            <button onClick={() => setEditingMember(null)}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground"
              style={{ border: '1px solid var(--border)' }}>
              {t('Cancel')}
            </button>
            <button
              onClick={async () => {
                if (!memberForm.name.trim()) { toast.error(t('Name is required')); return; }
                const now = new Date().toISOString();
                const member: TeamMember = editingMember === 'new'
                  ? { id: uuidv4(), name: memberForm.name.trim(), phone: memberForm.phone || undefined, email: memberForm.email || undefined, active: memberForm.active, createdAt: now, updatedAt: now }
                  : { ...editingMember, name: memberForm.name.trim(), phone: memberForm.phone || undefined, email: memberForm.email || undefined, active: memberForm.active, updatedAt: now };
                await saveTeamMember(member);
                toast.success(editingMember === 'new' ? t('{name} added', { name: member.name }) : t('{name} updated', { name: member.name }));
                setEditingMember(null);
              }}
              className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary">
              {editingMember === 'new' ? t('Add Member') : t('Save Changes')}
            </button>
          </div>
        </RightDrawer>
      )}

      {/* Confirm delete member dialog */}
      {confirmDeleteMember && (() => {
        const m = state.teamMembers.find(x => x.id === confirmDeleteMember);
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
            <div className="mp-card w-full max-w-xs p-6 shadow-2xl border-destructive/20 text-center">
              <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mb-4 mx-auto">
                <Trash2 size={24} className="text-destructive" />
              </div>
              <p className="text-sm font-bold text-foreground mb-1">{t('Remove {name}?', { name: m?.name })}</p>
              <p className="text-xs text-muted-foreground mb-6">{t('This only removes the team member record. Historical sales data is preserved.')}</p>
              <div className="flex gap-3">
                <button onClick={() => setConfirmDeleteMember(null)}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground border border-border hover:bg-muted transition-colors">
                  {t('Cancel')}
                </button>
                <button onClick={async () => {
                  await deleteTeamMember(confirmDeleteMember);
                  toast.success(t('Team member removed'));
                  setConfirmDeleteMember(null);
                  setEditingMember(null);
                }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] bg-destructive hover:bg-destructive/90 transition-colors">
                  {t('Remove')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modals */}
      {editingShow !== null && (
        <NewShowModal
          projectId={projectId}
          initialShow={editingShow !== 'new' ? editingShow : undefined}
          onExisting={(id) => {
            pickNewShow(id);
            setEditingShow(null);
            toast.info(t('This show is already in MerchPad'));
          }}
          onSave={async (s, message) => {
            await saveShow(s);
            if (editingShow === 'new') pickNewShow(s.id);
            setEditingShow(null);
            toast.success(message ?? (editingShow === 'new' ? t('Show added') : t('Show updated')));
          }}
          onClose={() => { startAfterShow.current = false; setEditingShow(null); }}
        />
      )}

      {fixing && (
        <StockFixSheet {...fixing} placeName={fixing.place === 'road' ? t('Road') : warehouseName} onClose={() => setFixing(null)} />
      )}
      {addingPlace && <AddPlaceSheet onClose={() => setAddingPlace(false)} />}

      {confirmDeleteProductId && (() => {
        const p = products.find(x => x.id === confirmDeleteProductId);
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
            <div className="mp-card w-full max-w-xs p-6 shadow-2xl border-destructive/20 text-center">
              <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mb-4 mx-auto">
                <Trash2 size={24} className="text-destructive" />
              </div>
              <p className="text-sm font-bold text-foreground mb-1">{t('Delete {name}?', { name: p?.name })}</p>
              <p className="text-xs text-muted-foreground mb-6">{t('This will permanently remove the product and all its variants. This cannot be undone.')}</p>
              <div className="flex gap-3">
                <button onClick={() => setConfirmDeleteProductId(null)}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground border border-border hover:bg-muted transition-colors">
                  {t('Cancel')}
                </button>
                <button onClick={async () => {
                  if (p) await deleteProduct(p.id);
                  setConfirmDeleteProductId(null);
                  toast.success(t('Product deleted'));
                }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] bg-destructive hover:bg-destructive/90 transition-colors">
                  {t('Delete')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {confirmSuspendProductId && (() => {
        const p = products.find(x => x.id === confirmSuspendProductId);
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
            <div className="mp-card w-full max-w-xs p-6 shadow-2xl border-orange-500/20 text-center">
              <div className="w-12 h-12 rounded-full bg-orange-500/10 flex items-center justify-center mb-4 mx-auto">
                <UserX size={24} className="text-orange-500" />
              </div>
              <p className="text-sm font-bold text-foreground mb-1">{t('Suspend {name}?', { name: p?.name })}</p>
              <p className="text-xs text-muted-foreground mb-6">{t('Suspended products are hidden from the sales screen but their stock is preserved.')}</p>
              <div className="flex gap-3">
                <button onClick={() => setConfirmSuspendProductId(null)}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground border border-border hover:bg-muted transition-colors">
                  {t('Cancel')}
                </button>
                <button onClick={async () => {
                  if (p) {
                    const updated = { ...p, status: 'suspended' as const, updatedAt: new Date().toISOString() };
                    await saveProduct(updated);
                    toast.success(t('{name} suspended', { name: p.name }));
                  }
                  setConfirmSuspendProductId(null);
                }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] bg-orange-500 hover:bg-orange-600 transition-colors">
                  {t('Suspend')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {confirmDeleteShowId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="mp-card w-full max-w-xs p-6 shadow-2xl border-destructive/20">
            <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mb-4 mx-auto">
              <Trash2 size={24} className="text-destructive" />
            </div>
            <p className="text-center text-sm font-bold text-foreground mb-1">{t('Delete this show?')}</p>
            <p className="text-center text-xs text-muted-foreground mb-6">{t('Historical data will be preserved, but the show will be removed from lists.')}</p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDeleteShowId(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground border border-border hover:bg-muted transition-colors">
                {t('Cancel')}
              </button>
              <button onClick={async () => {
                await deleteShow(confirmDeleteShowId);
                if (selectedShowId === confirmDeleteShowId) {
                  const remaining = shows.filter(s => s.id !== confirmDeleteShowId);
                  setSelectedShowId(remaining.find(s => s.status === 'upcoming')?.id ?? remaining[0]?.id ?? '');
                }
                setConfirmDeleteShowId(null);
                toast.success(t('Show deleted'));
              }}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] bg-destructive hover:bg-destructive/90 transition-colors">
                {t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showStartSale && (
        <StartSaleModal
          showId={selectedShowId}
          onStart={async (repName, stand) => {
            await startSession(selectedShowId, repName, stand);
            setShowStartSale(false);
            toast.success(t('Sale session started!'));
            navigate('/tally');
          }}
          onClose={() => setShowStartSale(false)}
        />
      )}
      {showOneOff && (
        <OneOffModal
          onStart={async (repName) => {
            await startOneOffSession(repName);
            setShowOneOff(false);
            toast.success(t('OneOff Sale started!'));
            navigate('/tally');
          }}
          onClose={() => setShowOneOff(false)}
        />
      )}

    </div>
  );
}

// ── OneOff Sale Modal ──────────────────────────────────────────────────────

function OneOffModal({ onStart, onClose }: { onStart: (repName: string) => Promise<void>; onClose: () => void }) {
  const [repName, setRepName] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleStart() {
    if (!repName.trim()) { toast.error(t('Enter your name')); return; }
    setLoading(true);
    try { await onStart(repName.trim()); } finally { setLoading(false); }
  }

  return (
    <RightDrawer open={true} onClose={onClose} title={t('OneOff Sale')} subtitle={t('No show required')}>
      <div className="min-h-0 overflow-y-auto p-3 space-y-4">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: 'color-mix(in srgb, var(--mp-warn) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 20%, transparent)' }}>
          <SpeedRabbit size={14} className="text-amber-400 flex-shrink-0" />
          <p className="text-xs text-amber-300">{t('Shows up in Stats → Sessions as a OneOff')}</p>
        </div>
        <div>
          <label className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider block mb-1.5">{t('Rep Name *')}</label>
          <input
            type="text"
            value={repName}
            onChange={e => setRepName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleStart()}
            placeholder={t('Your name')}
            className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder:text-[color:var(--nb-muted)] outline-none"
            style={{ background: 'color-mix(in srgb, var(--nb-ink) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 20%, transparent)' }}
            autoFocus
          />
        </div>
        <button
          onClick={handleStart}
          disabled={loading}
          className="w-full py-3.5 rounded-2xl text-base font-black text-[color:var(--nb-on)] flex items-center justify-center gap-2"
          style={{ background: 'var(--mp-warn-fill)', boxShadow: '0 0 20px color-mix(in srgb, var(--mp-warn) 30%, transparent)' }}>
          {loading ? <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" /> : <SpeedRabbit size={18} />}
          {t('Start OneOff Sale')}
        </button>
      </div>
    </RightDrawer>
  );
}
