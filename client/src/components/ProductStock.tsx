/**
 * Product stock pieces for the Office product card and the Stock page:
 * - StockFixSheet: tap a count to type the real number (a reason is asked only when it goes down)
 * - AddPlaceSheet: create the warehouse (or van, shop…) — it doesn't exist until the user makes it
 * - ProductMenu: the "⋯" menu with Edit / Suspend / Delete
 * - StockHistory: recent stock movements, newest first
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { useMoshlyAuth } from '../contexts/MoshlyAuthContext';
import { useProjects } from '../contexts/ProjectContext';
import { AuditEntry, StockAdjustment, setSetting, enqueueSync } from '../lib/db';
import { cn } from '../lib/utils';
import { actorText, dateText, savedReason, savedText, t, timeText } from '../lib/lang';

export type StockPlace = 'road' | 'warehouse';

/** Count a variant holds in a place */
export function placeStock(v: { roadStock?: number; currentStock: number; warehouseStock?: number }, place: StockPlace) {
  return place === 'warehouse' ? (v.warehouseStock ?? 0) : (v.roadStock ?? v.currentStock);
}

/** Name of the person making a change: the seller name set on this device, else the Moshly account */
export function useActorName() {
  const { state } = useMerchPad();
  const { user } = useMoshlyAuth();
  return state.activeSession?.repName || state.repName || user?.email?.split('@')[0] || t('Me');
}

/** Turns the warehouse on (with a name) or off, on this device and on the server */
export function useWarehouseSetting() {
  const { dispatch } = useMerchPad();
  const { activeProject } = useProjects();
  return async (enabled: boolean, name?: string) => {
    const projectId = activeProject?.id;
    if (!projectId) return;
    const payload: { warehouseEnabled: boolean; warehouseName?: string; defaultStockLocation?: 'road' } = { warehouseEnabled: enabled };
    await setSetting(projectId, 'warehouseEnabled', enabled);
    await enqueueSync(projectId, 'settings_update', { key: 'warehouseEnabled', value: enabled });
    if (name !== undefined) {
      payload.warehouseName = name;
      await setSetting(projectId, 'warehouseName', name);
      await enqueueSync(projectId, 'settings_update', { key: 'warehouseName', value: name });
    }
    if (!enabled) {
      payload.defaultStockLocation = 'road';
      await setSetting(projectId, 'defaultStockLocation', 'road');
    }
    dispatch({ type: 'SET_SETTINGS', payload });
  };
}

// ── Bottom sheet shell ─────────────────────────────────────────────────────

export function Sheet({ title, aside, onClose, children }: { title: string; aside?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Portal: page wrappers animate with transforms, which would trap the sheet under the tab bar
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 animate-in fade-in"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={title}
        className="mp-sheet w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+20px)] space-y-4"
        style={{ background: 'var(--card)', border: '2.5px solid var(--nb-line)', borderBottom: 0 }}>
        <div className="flex items-baseline gap-2">
          <h2 className="flex-1 text-lg font-black text-foreground">{title}</h2>
          {aside && <span className="text-sm font-semibold text-[color:var(--nb-muted)]">{aside}</span>}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Confirmation row at the foot of a sheet: Cancel 30%, the action 70% */
export function SheetActions({ onCancel, onConfirm, disabled, children }: {
  onCancel: () => void; onConfirm: () => void | Promise<void>; disabled?: boolean; children: React.ReactNode;
}) {
  const working = useRef(false); // a double tap must not move or correct the stock twice
  async function confirm() {
    if (working.current) return;
    working.current = true;
    try { await onConfirm(); }
    finally { setTimeout(() => { working.current = false; }, 300); } // once the sheet is off the screen
  }
  return (
    <div className="grid grid-cols-[3fr_7fr] gap-3">
      <button type="button" onClick={onCancel} className="mp-step h-12 rounded-lg text-base font-bold">{t('Cancel')}</button>
      <button type="button" onClick={confirm} disabled={disabled}
        className="mp-btn-primary h-12 rounded-lg text-base font-black disabled:opacity-40">{children}</button>
    </div>
  );
}

const DOWN_REASONS: Array<{ key: StockAdjustment['reason']; label: string }> = [
  { key: 'damaged', label: t('Damaged') },
  { key: 'theft', label: t('Stolen') },
  { key: 'counting_error', label: t('Miscounted') },
  { key: 'other', label: t('Other') },
];

// ── Correct a count ────────────────────────────────────────────────────────

export function StockFixSheet({ productId, variantId, variantName, place, placeName, current, onClose }: {
  productId: string; variantId: string; variantName: string; place: StockPlace; placeName: string; current: number; onClose: () => void;
}) {
  const { adjustStock } = useMerchPad();
  const actor = useActorName();
  const [value, setValue] = useState(current);
  const [text, setText] = useState(String(current));
  const [reason, setReason] = useState<StockAdjustment['reason'] | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); }); }, []);

  const delta = value - current;
  const needsReason = delta < 0 && !reason;
  function set(n: number) { const v = Math.max(0, n); setValue(v); setText(String(v)); }

  async function save() {
    if (delta === 0 || needsReason || busy) return;
    setBusy(true);
    await adjustStock(variantId, productId, variantName, delta, delta > 0 ? 'restock' : reason!, notes.trim() || undefined, actor, place);
    toast.success(`${variantName}: ${current} → ${value}`);
    onClose();
  }

  return (
    <Sheet title={`${variantName} · ${placeName}`} aside={t('was {current}', { current })} onClose={onClose}>
      <div className="flex items-center justify-center gap-3">
        <button type="button" onClick={() => set(value - 1)} aria-label={t('One less')} className="mp-step w-14 h-14 rounded-lg flex items-center justify-center"><Minus size={22} /></button>
        <input ref={input} type="text" inputMode="numeric" enterKeyHint="done" aria-label={t('New count for {name} in {place}', { name: variantName, place: placeName })}
          value={text}
          onChange={e => { const typed = e.target.value.replace(/\D/g, ''); setText(typed); setValue(typed === '' ? 0 : parseInt(typed, 10)); }}
          onKeyDown={e => { if (e.key === 'Enter') save(); }}
          className="mp-num-field w-28 h-16 rounded-lg text-center text-4xl font-black mp-mono outline-none"
          style={{ background: 'var(--background)', border: '2.5px solid var(--nb-line)' }} />
        <button type="button" onClick={() => set(value + 1)} aria-label={t('One more')} className="mp-step w-14 h-14 rounded-lg flex items-center justify-center"><Plus size={22} /></button>
      </div>
      {delta < 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">{t('Why {delta}?', { delta })}</p>
          <div className="flex flex-wrap gap-2">
            {DOWN_REASONS.map(r => (
              <button key={r.key} type="button" onClick={() => setReason(r.key)} aria-pressed={reason === r.key}
                className={cn('mp-chip min-h-10 px-4 rounded-full text-sm font-bold', reason === r.key && 'is-on')}>{r.label}</button>
            ))}
          </div>
          {reason === 'other' && (
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('What happened?')}
              className="w-full h-11 px-3 rounded-lg text-base text-foreground outline-none"
              style={{ background: 'var(--background)', border: '2px solid var(--nb-line)' }} />
          )}
        </div>
      )}
      <SheetActions onCancel={onClose} onConfirm={save} disabled={delta === 0 || needsReason || busy}>
        {delta === 0 ? t('No change') : needsReason ? t('Pick a reason') : t('Save ({change})', { change: `${delta > 0 ? '+' : ''}${delta}` })}
      </SheetActions>
      <p className="text-center text-xs text-[color:var(--nb-muted)]">{t('Logged as {actor}', { actor })}</p>
    </Sheet>
  );
}

// ── Create the warehouse ───────────────────────────────────────────────────

export function AddPlaceSheet({ onClose, onCreated }: { onClose: () => void; onCreated?: () => void }) {
  const setWarehouse = useWarehouseSetting();
  const [name, setName] = useState(t('Warehouse'));
  async function create() {
    const n = name.trim();
    if (!n) { toast.error(t('Give it a name')); return; }
    await setWarehouse(true, n);
    toast.success(t('{n} created. Stock now has its own tab.', { n }));
    onCreated?.();
    onClose();
  }
  return (
    <Sheet title={t('Add a place for stock')} onClose={onClose}>
      <p className="text-sm text-[color:var(--nb-muted)]">
        {t('Stock you keep away from the road: a warehouse, a van, a shop. You keep selling from the road; the new place gets its own column and a Stock tab.')}
      </p>
      <input value={name} onChange={e => setName(e.target.value)} aria-label={t('Name of the place')} autoFocus
        onKeyDown={e => { if (e.key === 'Enter') create(); }}
        className="w-full h-12 px-3 rounded-lg text-base font-semibold text-foreground outline-none"
        style={{ background: 'var(--background)', border: '2.5px solid var(--nb-line)' }} />
      <div className="flex flex-wrap gap-2">
        {[t('Warehouse'), t('Van'), t('Shop'), t('Home')].map(n => (
          <button key={n} type="button" onClick={() => setName(n)} aria-pressed={name === n}
            className={cn('mp-chip min-h-10 px-4 rounded-full text-sm font-bold', name === n && 'is-on')}>{n}</button>
        ))}
      </div>
      <SheetActions onCancel={onClose} onConfirm={create}>{t('Create')}</SheetActions>
    </Sheet>
  );
}

// ── "⋯" menu ───────────────────────────────────────────────────────────────

export function ProductMenu({ suspended, onEdit, onToggleSuspend, onDelete }: {
  suspended: boolean; onEdit: () => void; onToggleSuspend: () => void; onDelete: () => void;
}) {
  // Drawn in a portal at a fixed spot: inside the card it went under the next product's card.
  const [at, setAt] = useState<{ top: number; right: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) setAt(null);
    };
    const shut = () => setAt(null);
    document.addEventListener('pointerdown', close);
    window.addEventListener('scroll', shut, true);
    window.addEventListener('resize', shut);
    return () => {
      document.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', shut, true);
      window.removeEventListener('resize', shut);
    };
  }, [at]);
  function toggle() {
    if (at) { setAt(null); return; }
    const r = btn.current!.getBoundingClientRect();
    // Open upwards when there isn't room for it above the tab bar
    const up = window.innerHeight - r.bottom < 240;
    setAt({ top: up ? r.top - 6 : r.bottom + 6, right: window.innerWidth - r.right, up });
  }
  const item = 'w-full text-left px-3 py-3 rounded-md text-sm font-bold hover:bg-[color:var(--muted)]';
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-label={t('More actions')} aria-expanded={!!at} aria-haspopup="menu"
        className="mp-step w-11 h-11 rounded-lg flex items-center justify-center"><MoreHorizontal size={20} /></button>
      {at && createPortal(
        <div ref={box} role="menu" className="fixed z-[90] w-48 p-1.5 rounded-lg"
          style={{ top: at.top, right: at.right, transform: at.up ? 'translateY(-100%)' : undefined,
            background: 'var(--card)', border: '2.5px solid var(--nb-line)', boxShadow: '4px 4px 0 0 var(--nb-shadow-color, #000)' }}>
          <button role="menuitem" className={item} onClick={() => { setAt(null); onEdit(); }}>{t('Edit product')}</button>
          <button role="menuitem" className={item} onClick={() => { setAt(null); onToggleSuspend(); }}>{suspended ? t('Activate') : t('Suspend')}</button>
          <button role="menuitem" className={cn(item, 'text-destructive')} onClick={() => { setAt(null); onDelete(); }}>{t('Delete…')}</button>
        </div>,
        document.body,
      )}
    </>
  );
}

// ── History ────────────────────────────────────────────────────────────────

function shortDate(iso: string) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return timeText(d);
  return dateText(d, { day: 'numeric', month: 'short' });
}

/** Stock movements (corrections and moves); `variantIds` limits them to one product */
export function StockHistory({ variantIds, limit = 6, names }: { variantIds?: string[]; limit?: number; names?: Record<string, string> }) {
  const { getAuditLog, state } = useMerchPad();
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const key = variantIds?.join(',') ?? '*';
  useEffect(() => {
    let live = true;
    getAuditLog().then(all => {
      if (!live) return;
      const ids = variantIds ? new Set(variantIds) : null;
      setRows(all.filter(e => (e.action === 'stock_adjusted' || e.action === 'stock_transferred') && (!ids || ids.has(e.entityId))).slice(0, limit));
    });
    return () => { live = false; };
    // products change whenever stock changes, so the list refreshes after each save
  }, [getAuditLog, key, limit, state.products]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows) return null;
  if (rows.length === 0) return <p className="text-sm text-[color:var(--nb-muted)]">{t('No stock changes yet.')}</p>;
  return (
    <ul className="mp-history text-sm">
      {rows.map(e => (
        <li key={e.id} className="grid grid-cols-[52px_1fr] gap-2 py-2">
          <span className="text-[color:var(--nb-muted)] font-semibold">{shortDate(e.timestamp)}</span>
          <span className="text-foreground">{names?.[e.entityId] ? <b>{names[e.entityId]} · </b> : null}{historyText(e, state.settings.warehouseName || t('Warehouse'))}</span>
        </li>
      ))}
    </ul>
  );
}

function historyText(e: AuditEntry, whName: string) {
  // "Stock adjusted (road): Tee M -2 (damaged)" → "−2 road · damaged · Ana"
  const m = /^Stock adjusted \((road|warehouse)\): .* ([+-]?\d+) \((\w+)\)(?: — (.*))?$/.exec(e.description);
  if (m) {
    const n = parseInt(m[2], 10);
    return `${n > 0 ? '+' : ''}${n} ${m[1] === 'warehouse' ? whName : t('road')} · ${savedReason(m[3])}${m[4] ? ` (${savedReason(m[4])})` : ''} · ${actorText(e.actorName)}`;
  }
  const moved = /WH→Road \+(\d+)|Road→WH \+(\d+)/.exec(e.description);
  if (moved) return `${t(moved[1] ? 'moved {n} from {place} to road' : 'moved {n} from road to {place}', { n: moved[1] ?? moved[2], place: whName })} · ${actorText(e.actorName)}`;
  return `${savedText(e.description)} · ${actorText(e.actorName)}`;
}
