/**
 * Stock — everything about stock away from the road, on its own page.
 * It only shows in the bottom bar once the user has created a warehouse (or van, shop…);
 * someone who only sells from the road never sees it.
 */

import { useMemo, useState } from 'react';
import { ChevronRight, Minus, PackagePlus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { Product, ProductVariant } from '../lib/db';
import { cn } from '../lib/utils';
import { AddPlaceSheet, Sheet, SheetActions, StockHistory, StockPlace, placeStock, useActorName } from '../components/ProductStock';
import { t } from '../lib/lang';

type Row = { product: Product; variant: ProductVariant; label: string };

function QtyInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <input type="text" inputMode="numeric" enterKeyHint="done" aria-label={label} value={value} placeholder="0"
      onFocus={e => e.target.select()}
      onChange={e => onChange(e.target.value.replace(/\D/g, ''))}
      className="mp-num-field w-20 h-11 rounded-lg text-center text-lg font-black mp-mono outline-none"
      style={{ background: 'var(--background)', border: '2.5px solid var(--nb-line)' }} />
  );
}

/** − number + : tap the buttons or type the number */
function Stepper({ value, onChange, max, label }: { value: string; onChange: (n: number) => void; max?: number; label: string }) {
  const k = parseInt(value || '0', 10);
  const set = (x: number) => onChange(Math.max(0, max === undefined ? x : Math.min(max, x)));
  return (
    <span className="flex items-center gap-1.5">
      <button type="button" onClick={() => set(k - 1)} disabled={k === 0} aria-label={t('One less {n}', { n: label })} className="mp-step w-10 h-11 rounded-lg flex items-center justify-center disabled:opacity-30"><Minus size={18} strokeWidth={3} /></button>
      <input type="text" inputMode="numeric" enterKeyHint="done" aria-label={label} value={value} placeholder="0"
        onFocus={e => e.target.select()} onChange={e => set(parseInt(e.target.value.replace(/\D/g, '') || '0', 10))}
        className="mp-num-field w-12 h-11 rounded-lg text-center text-lg font-black mp-mono outline-none" style={{ background: 'var(--background)', border: '2.5px solid var(--nb-line)' }} />
      <button type="button" onClick={() => set(k + 1)} disabled={max !== undefined && k >= max} aria-label={t('One more {n}', { n: label })} className="mp-step w-10 h-11 rounded-lg flex items-center justify-center disabled:opacity-30"><Plus size={18} strokeWidth={3} /></button>
    </span>
  );
}

export default function StockPage() {
  const { state, transferStock, adjustStock } = useMerchPad();
  const { products, settings } = state;
  const actor = useActorName();
  const whName = settings.warehouseName || t('Warehouse');
  const name = (p: StockPlace) => (p === 'road' ? t('Road') : whName);
  const [adding, setAdding] = useState(false);
  const [sheet, setSheet] = useState<null | 'refill'>(null);
  const [open, setOpen] = useState<Product | null>(null);

  const rows: Row[] = useMemo(() => products.filter(p => p.status !== 'suspended').flatMap(p =>
    p.variants.map(v => ({ product: p, variant: v, label: p.variants.length > 1 ? `${p.name} · ${v.name}` : p.name }))), [products]);
  const names = useMemo(() => Object.fromEntries(products.flatMap(p => p.variants.map(v => [v.id, p.variants.length > 1 ? `${p.name} ${v.name}` : p.name]))), [products]);
  const total = (pl: StockPlace) => rows.reduce((s, r) => s + placeStock(r.variant, pl), 0);

  if (!settings.warehouseEnabled) {
    return (
      <div className="px-4 pt-6 space-y-4 animate-fade-in">
        <h1 className="m-title">{t('Stock')}</h1>
        <div className="mp-card p-4 space-y-3">
          <p className="text-sm text-foreground">{t('Right now everything you have is on the road. Add a warehouse, van or shop when you keep stock somewhere else.')}</p>
          <button onClick={() => setAdding(true)} className="mp-btn-primary h-11 px-4 rounded-lg text-sm font-black">{t('+ Add a place')}</button>
        </div>
        {adding && <AddPlaceSheet onClose={() => setAdding(false)} />}
      </div>
    );
  }

  return (
    <div className="px-4 pt-6 pb-4 space-y-4 animate-fade-in">
      <h1 className="m-title">{t('Stock')}</h1>

      <div className="grid grid-cols-2 gap-3">
        {(['road', 'warehouse'] as StockPlace[]).map(pl => (
          <div key={pl} className="mp-card p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)] truncate">{name(pl)}</p>
            <p className="text-2xl font-black mp-mono text-foreground">{total(pl)}</p>
          </div>
        ))}
      </div>

      <button onClick={() => setSheet('refill')} className="mp-btn-primary w-full h-12 rounded-lg text-base font-black flex items-center justify-center gap-2"><PackagePlus size={18} /> {t('Refill the road')}</button>

      <section className="space-y-3" aria-label={t('Products')}>
        <p className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">{t('Products · tap one to move or recount')}</p>
        {products.length === 0 && <p className="text-sm text-[color:var(--nb-muted)]">{t('No products yet.')}</p>}
        {products.map(p => {
          const road = p.variants.reduce((s, v) => s + placeStock(v, 'road'), 0);
          const wh = p.variants.reduce((s, v) => s + placeStock(v, 'warehouse'), 0);
          const all = road + wh;
          const vName = (v: ProductVariant) => (p.variants.length > 1 ? v.name : '');
          const out = p.variants.filter(v => placeStock(v, 'road') <= 0);
          const low = p.variants.filter(v => { const r = placeStock(v, 'road'); return r > 0 && r <= 3; });
          return (
            <button key={p.id} type="button" onClick={() => setOpen(p)} aria-label={t('{name}: {n} on the road, {n2} in {place}. Open', { name: p.name, n: road, n2: wh, place: whName })}
              className={cn('mp-stock-card w-full text-left rounded-xl p-3 flex items-center gap-3', p.status === 'suspended' && 'opacity-50')}>
              <span className="flex-1 min-w-0 space-y-2">
                <span className="flex items-baseline gap-2">
                  <span className="text-base font-black text-foreground truncate">{p.name}</span>
                  {p.variants.length > 1 && <span className="text-xs text-[color:var(--nb-muted)] whitespace-nowrap">{t('{n} sizes', { n: p.variants.length })}</span>}
                </span>
                <span className="mp-stock-bar" aria-hidden>
                  <span className="mp-stock-bar__road" style={{ width: all ? `${(road / all) * 100}%` : 0 }} />
                </span>
                <span className="flex items-center gap-3 text-xs font-bold">
                  <span className="flex items-center gap-1.5"><span className="mp-stock-key mp-stock-key--road" />{t('Road')} <b className={cn('mp-mono text-sm', road <= 0 && 'text-[color:var(--destructive)]')}>{road}</b></span>
                  <span className="flex items-center gap-1.5 min-w-0"><span className="mp-stock-key" /><span className="truncate">{whName}</span> <b className="mp-mono text-sm">{wh}</b></span>
                </span>
                {(out.length > 0 || low.length > 0) && (
                  <span className="flex flex-wrap gap-1.5">
                    {out.length > 0 && <span className="mp-stock-flag is-out">{p.variants.length > 1 ? t('Out: {names}', { names: out.map(vName).join(', ') }) : t('Out on the road')}</span>}
                    {low.length > 0 && <span className="mp-stock-flag">{p.variants.length > 1 ? t('Low: {names}', { names: low.map(vName).join(', ') }) : t('Low on the road')}</span>}
                  </span>
                )}
              </span>
              <span className="mp-stock-open" aria-hidden><ChevronRight size={20} strokeWidth={3} /></span>
            </button>
          );
        })}
      </section>

      <div className="mp-card p-3">
        <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">{t('History')}</p>
        <StockHistory names={names} limit={20} />
      </div>

      {sheet === 'refill' && <RefillSheet rows={rows} whName={whName} onClose={() => setSheet(null)} transfer={transferStock} />}
      {open && <ProductStockSheet product={open} name={name} actor={actor} onClose={() => setOpen(null)} transfer={transferStock} adjust={adjustStock} />}
    </div>
  );
}

type Transfer = ReturnType<typeof useMerchPad>['transferStock'];
type Adjust = ReturnType<typeof useMerchPad>['adjustStock'];

function RefillSheet({ rows, whName, onClose, transfer }: { rows: Row[]; whName: string; onClose: () => void; transfer: Transfer }) {
  const [target, setTarget] = useState('10');
  // What the user changed by hand, per variant; the rest follows the target
  const [edited, setEdited] = useState<Record<string, string>>({});
  const upTo = parseInt(target || '0', 10);
  const suggested = (r: Row) => Math.min(Math.max(0, upTo - placeStock(r.variant, 'road')), placeStock(r.variant, 'warehouse'));
  const qty = (r: Row) => {
    const e = edited[r.variant.id];
    return e === undefined ? suggested(r) : Math.min(parseInt(e || '0', 10), placeStock(r.variant, 'warehouse'));
  };
  // Only variants that have something in the warehouse can be refilled
  const list = rows.filter(r => placeStock(r.variant, 'warehouse') > 0);
  const total = list.reduce((s, r) => s + qty(r), 0);
  async function save() {
    for (const r of list) { const n = qty(r); if (n > 0) await transfer(r.variant.id, r.product.id, r.variant.name, 'to_road', n, 'Refill'); }
    toast.success(total ? t('Road refilled ({total} units)', { total }) : t('Nothing moved'));
    onClose();
  }
  return (
    <Sheet title={t('Refill the road')} aside={t('from {place}', { place: whName })} onClose={onClose}>
      <div className="flex items-center gap-3">
        <span className="flex-1 text-sm text-foreground">{t('Bring each one on the road up to')}</span>
        <QtyInput value={target} label={t('Units per variant on the road')} onChange={v => { setTarget(v); setEdited({}); }} />
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-[color:var(--nb-muted)]">{t('{place} is empty.', { place: whName })}</p>
      ) : (
        <ul className="mp-history">
          <li className="grid grid-cols-[minmax(0,1fr)_auto_132px] gap-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">
            <span>{t('Product')}</span><span className="text-right">{t('On the road')}</span><span className="text-center">{t('Bring')}</span>
          </li>
          {list.map(r => {
            const road = placeStock(r.variant, 'road'), n = qty(r);
            return (
              <li key={r.variant.id} className="grid grid-cols-[minmax(0,1fr)_auto_132px] items-center gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground truncate">{r.label}</span>
                  <span className="block text-xs text-[color:var(--nb-muted)]">{t('{n} in {place}', { n: placeStock(r.variant, 'warehouse'), place: whName })}</span>
                </span>
                <span className="text-sm font-black mp-mono text-right whitespace-nowrap">
                  <span className={cn(road <= 0 && 'text-[color:var(--destructive)]')}>{road}</span>
                  {n > 0 && <span> → {road + n}</span>}
                </span>
                <Stepper value={edited[r.variant.id] ?? String(suggested(r))} max={placeStock(r.variant, 'warehouse')} label={t('How many {name} to bring to the road', { name: r.label })}
                  onChange={v => setEdited(e => ({ ...e, [r.variant.id]: String(v) }))} />
              </li>
            );
          })}
        </ul>
      )}
      <SheetActions onCancel={onClose} onConfirm={save} disabled={!total}>
        {total ? t('Refill ({total})', { total }) : t('Nothing to bring')}
      </SheetActions>
    </Sheet>
  );
}

/** Everything about one product's stock: move between places, or recount */
function ProductStockSheet({ product, name, actor, onClose, transfer, adjust }: {
  product: Product; name: (p: StockPlace) => string; actor: string; onClose: () => void; transfer: Transfer; adjust: Adjust;
}) {
  type Mode = 'to_road' | 'to_warehouse' | 'count';
  const [mode, setMode] = useState<Mode>('to_road');
  const [qty, setQty] = useState<Record<string, string>>({});
  const vs = product.variants;
  const label = (v: ProductVariant) => (vs.length > 1 ? v.name : product.name);
  const from: StockPlace = mode === 'to_warehouse' ? 'road' : 'warehouse';
  const n = (v: ProductVariant) => parseInt(qty[v.id] || '0', 10);
  const moving = mode === 'count' ? 0 : vs.reduce((s, v) => s + Math.min(n(v), placeStock(v, from)), 0);
  // Recount: one field per place, keyed "<variant>:<place>"
  const places: StockPlace[] = ['road', 'warehouse'];
  const counted = vs.flatMap(v => places.map(pl => ({ v, pl, typed: qty[`${v.id}:${pl}`] })))
    .filter(c => c.typed !== undefined && c.typed !== '' && parseInt(c.typed, 10) !== placeStock(c.v, c.pl));
  async function save() {
    if (mode === 'count') {
      for (const c of counted) await adjust(c.v.id, product.id, c.v.name, parseInt(c.typed!, 10) - placeStock(c.v, c.pl), 'counting_error', 'Recount', actor, c.pl);
      toast.success(counted.length ? t('{name} recounted', { name: product.name }) : t('All counts match'));
    } else {
      for (const v of vs) { const k = Math.min(n(v), placeStock(v, from)); if (k > 0) await transfer(v.id, product.id, v.name, mode, k); }
      toast.success(mode === 'to_road' ? t('Moved {n} to the road', { n: moving }) : t('Moved {n} to {place}', { n: moving, place: name('warehouse') }));
    }
    onClose();
  }
  const modes: [Mode, string][] = [['to_road', t('To the road')], ['to_warehouse', t('To {place}', { place: name('warehouse') })], ['count', t('Recount')]];
  return (
    <Sheet title={product.name} aside={`${name('road')} ${vs.reduce((sum, v) => sum + placeStock(v, 'road'), 0)} · ${name('warehouse')} ${vs.reduce((sum, v) => sum + placeStock(v, 'warehouse'), 0)}`} onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        {modes.map(([m, text]) => (
          <button key={m} type="button" onClick={() => { setMode(m); setQty({}); }} aria-pressed={mode === m}
            className={cn('mp-chip min-h-11 px-1 rounded-lg text-xs font-bold leading-tight', mode === m && 'is-on')}>{text}</button>
        ))}
      </div>
      {mode === 'count' ? (
        <ul className="mp-history">
          {vs.map(v => (
            <li key={v.id} className="py-2.5 space-y-2">
              <span className="block text-base font-black text-foreground truncate">{label(v)}</span>
              {places.map(pl => {
                const key = `${v.id}:${pl}`, was = placeStock(v, pl), typed = qty[key];
                const changed = typed !== undefined && typed !== '' && parseInt(typed, 10) !== was;
                return (
                  <span key={pl} className="flex items-center gap-3">
                    <span className="flex-1 min-w-0 text-sm font-bold truncate">{name(pl)}
                      {changed && <span className="ml-2 text-xs text-[color:var(--nb-muted)] mp-mono">{t('was {was}', { was })}</span>}</span>
                    <Stepper value={typed ?? String(was)} label={t('{name} counted in {place}', { name: label(v), place: name(pl) })} onChange={x => setQty(q => ({ ...q, [key]: String(x) }))} />
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mp-history">
          {vs.map(v => {
            const road = placeStock(v, 'road'), wh = placeStock(v, 'warehouse'), max = placeStock(v, from), k = Math.min(n(v), max);
            const roadAfter = mode === 'to_road' ? road + k : road - k, whAfter = mode === 'to_road' ? wh - k : wh + k;
            const set = (x: number) => setQty(q => ({ ...q, [v.id]: String(Math.max(0, Math.min(max, x))) }));
            return (
              <li key={v.id} className="flex items-center gap-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-black text-foreground truncate">{label(v)}</span>
                  <span className="block text-xs text-[color:var(--nb-muted)] mp-mono whitespace-nowrap">{t('Road')} <b className={cn('text-foreground', k > 0 && 'mp-stock-changed')}>{k > 0 ? `${road} → ${roadAfter}` : road}</b></span>
                  <span className="block text-xs text-[color:var(--nb-muted)] mp-mono whitespace-nowrap truncate">{name('warehouse')} <b className={cn('text-foreground', k > 0 && 'mp-stock-changed')}>{k > 0 ? `${wh} → ${whAfter}` : wh}</b></span>
                </span>
                {max === 0 ? (
                  <span className="text-xs text-[color:var(--nb-muted)] text-right w-[132px]">{from === 'road' ? t('None on the road') : t('None in {place}', { place: name(from) })}</span>
                ) : (
                  <Stepper value={qty[v.id] ?? ''} max={max} label={t('How many {name} to move', { name: label(v) })} onChange={set} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {mode === 'count' && <p className="text-xs text-[color:var(--nb-muted)]">{t('Type what you counted. Changes are logged as {actor}.', { actor })}</p>}
      <SheetActions onCancel={onClose} onConfirm={save} disabled={mode === 'count' ? !counted.length : !moving}>
        {mode === 'count' ? (counted.length ? t('Save recount') : t('No change')) : moving ? t('Move {moving}', { moving }) : t('Nothing to move')}
      </SheetActions>
    </Sheet>
  );
}
