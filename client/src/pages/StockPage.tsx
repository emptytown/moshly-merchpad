/**
 * Stock — everything about stock away from the road, on its own page.
 * It only shows in the bottom bar once the user has created a warehouse (or van, shop…);
 * someone who only sells from the road never sees it.
 */

import { useMemo, useState } from 'react';
import { ArrowRightLeft, ClipboardCheck, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { Product, ProductVariant } from '../lib/db';
import { cn } from '../lib/utils';
import { AddPlaceSheet, Sheet, StockHistory, StockPlace, placeStock, useActorName } from '../components/ProductStock';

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

export default function StockPage() {
  const { state, transferStock, adjustStock } = useMerchPad();
  const { products, settings } = state;
  const actor = useActorName();
  const whName = settings.warehouseName || 'Warehouse';
  const name = (p: StockPlace) => (p === 'road' ? 'Road' : whName);
  const [adding, setAdding] = useState(false);
  const [sheet, setSheet] = useState<null | 'move' | 'refill' | 'recount'>(null);

  const rows: Row[] = useMemo(() => products.filter(p => p.status !== 'suspended').flatMap(p =>
    p.variants.map(v => ({ product: p, variant: v, label: p.variants.length > 1 ? `${p.name} · ${v.name}` : p.name }))), [products]);
  const names = useMemo(() => Object.fromEntries(products.flatMap(p => p.variants.map(v => [v.id, p.variants.length > 1 ? `${p.name} ${v.name}` : p.name]))), [products]);
  const total = (pl: StockPlace) => rows.reduce((s, r) => s + placeStock(r.variant, pl), 0);

  if (!settings.warehouseEnabled) {
    return (
      <div className="px-4 pt-6 space-y-4 animate-fade-in">
        <h1 className="m-title">Stock</h1>
        <div className="mp-card p-4 space-y-3">
          <p className="text-sm text-foreground">Right now everything you have is on the road. Add a warehouse, van or shop when you keep stock somewhere else.</p>
          <button onClick={() => setAdding(true)} className="mp-btn-primary h-11 px-4 rounded-lg text-sm font-black">+ Add a place</button>
        </div>
        {adding && <AddPlaceSheet onClose={() => setAdding(false)} />}
      </div>
    );
  }

  return (
    <div className="px-4 pt-6 pb-4 space-y-4 animate-fade-in">
      <h1 className="m-title">Stock</h1>

      <div className="grid grid-cols-2 gap-3">
        {(['road', 'warehouse'] as StockPlace[]).map(pl => (
          <div key={pl} className="mp-card p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)] truncate">{name(pl)}</p>
            <p className="text-2xl font-black mp-mono text-foreground">{total(pl)}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setSheet('move')} className="mp-btn-primary h-11 px-4 rounded-lg text-sm font-black flex items-center gap-1.5"><ArrowRightLeft size={15} /> Move stock</button>
        <button onClick={() => setSheet('refill')} className="mp-step h-11 px-4 rounded-lg text-sm font-bold flex items-center gap-1.5"><PackagePlus size={15} /> Refill the road</button>
        <button onClick={() => setSheet('recount')} className="mp-step h-11 px-4 rounded-lg text-sm font-bold flex items-center gap-1.5"><ClipboardCheck size={15} /> Recount</button>
      </div>

      <div className="mp-card px-3 py-2 overflow-x-auto">
        <table className="mp-stock-table text-sm">
          <thead><tr><th>Product</th><th>Road</th><th className="truncate max-w-[90px]">{whName}</th></tr></thead>
          <tbody>
            {products.map(p => {
              const road = p.variants.reduce((s, v) => s + placeStock(v, 'road'), 0);
              const wh = p.variants.reduce((s, v) => s + placeStock(v, 'warehouse'), 0);
              return (
                <tr key={p.id} className={cn(p.status === 'suspended' && 'opacity-50')}>
                  <td>{p.name}</td>
                  <td className={cn(road <= 0 && 'is-low')}>{road}</td>
                  <td>{wh}</td>
                </tr>
              );
            })}
            {products.length === 0 && <tr><td colSpan={3} className="text-[color:var(--nb-muted)]">No products yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="mp-card p-3">
        <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">History</p>
        <StockHistory names={names} limit={20} />
      </div>

      {sheet === 'move' && <MoveSheet rows={rows} name={name} onClose={() => setSheet(null)} transfer={transferStock} />}
      {sheet === 'refill' && <RefillSheet rows={rows} whName={whName} onClose={() => setSheet(null)} transfer={transferStock} />}
      {sheet === 'recount' && <RecountSheet rows={rows} name={name} actor={actor} onClose={() => setSheet(null)} adjust={adjustStock} />}
    </div>
  );
}

type Transfer = ReturnType<typeof useMerchPad>['transferStock'];
type Adjust = ReturnType<typeof useMerchPad>['adjustStock'];

function MoveSheet({ rows, name, onClose, transfer }: { rows: Row[]; name: (p: StockPlace) => string; onClose: () => void; transfer: Transfer }) {
  const [from, setFrom] = useState<StockPlace>('warehouse');
  const to: StockPlace = from === 'road' ? 'warehouse' : 'road';
  const [qty, setQty] = useState<Record<string, string>>({});
  async function save() {
    let moved = 0;
    for (const r of rows) {
      const n = Math.min(parseInt(qty[r.variant.id] || '0', 10), placeStock(r.variant, from));
      if (n > 0) { await transfer(r.variant.id, r.product.id, r.variant.name, to === 'road' ? 'to_road' : 'to_warehouse', n); moved += n; }
    }
    toast[moved ? 'success' : 'message'](moved ? `Moved ${moved} to ${name(to)}` : 'Nothing to move');
    onClose();
  }
  return (
    <Sheet title="Move stock" onClose={onClose}>
      <div className="flex gap-2">
        {(['warehouse', 'road'] as StockPlace[]).map(pl => (
          <button key={pl} type="button" onClick={() => { setFrom(pl); setQty({}); }} aria-pressed={from === pl}
            className={cn('mp-chip flex-1 min-h-11 rounded-lg text-sm font-bold', from === pl && 'is-on')}>
            {name(pl)} → {name(pl === 'road' ? 'warehouse' : 'road')}
          </button>
        ))}
      </div>
      <ul className="mp-history">
        {rows.map(r => (
          <li key={r.variant.id} className="flex items-center gap-3 py-2">
            <span className="flex-1 text-sm font-semibold text-foreground truncate">{r.label}</span>
            <span className="text-xs text-[color:var(--nb-muted)]">has {placeStock(r.variant, from)}</span>
            <QtyInput value={qty[r.variant.id] ?? ''} label={`How many ${r.label} to move`} onChange={v => setQty(q => ({ ...q, [r.variant.id]: v }))} />
          </li>
        ))}
      </ul>
      <button type="button" onClick={save} className="mp-btn-primary w-full h-12 rounded-lg text-base font-black">Move</button>
    </Sheet>
  );
}

function RefillSheet({ rows, whName, onClose, transfer }: { rows: Row[]; whName: string; onClose: () => void; transfer: Transfer }) {
  const [target, setTarget] = useState('10');
  // What the user changed by hand, per variant; the rest follows the target
  const [edited, setEdited] = useState<Record<string, string>>({});
  const t = parseInt(target || '0', 10);
  const suggested = (r: Row) => Math.min(Math.max(0, t - placeStock(r.variant, 'road')), placeStock(r.variant, 'warehouse'));
  const qty = (r: Row) => {
    const e = edited[r.variant.id];
    return e === undefined ? suggested(r) : Math.min(parseInt(e || '0', 10), placeStock(r.variant, 'warehouse'));
  };
  // Only variants that have something in the warehouse can be refilled
  const list = rows.filter(r => placeStock(r.variant, 'warehouse') > 0);
  const total = list.reduce((s, r) => s + qty(r), 0);
  async function save() {
    for (const r of list) { const n = qty(r); if (n > 0) await transfer(r.variant.id, r.product.id, r.variant.name, 'to_road', n, 'Refill'); }
    toast.success(total ? `Road refilled (${total} units)` : 'Nothing moved');
    onClose();
  }
  return (
    <Sheet title="Refill the road" aside={`from ${whName}`} onClose={onClose}>
      <div className="flex items-center gap-3">
        <span className="flex-1 text-sm text-foreground">Bring each one on the road up to</span>
        <QtyInput value={target} label="Units per variant on the road" onChange={v => { setTarget(v); setEdited({}); }} />
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-[color:var(--nb-muted)]">{whName} is empty.</p>
      ) : (
        <ul className="mp-history">
          <li className="grid grid-cols-[minmax(0,1fr)_auto_80px] gap-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">
            <span>Product</span><span className="text-right">On the road</span><span className="text-center">Bring</span>
          </li>
          {list.map(r => {
            const road = placeStock(r.variant, 'road'), n = qty(r);
            return (
              <li key={r.variant.id} className="grid grid-cols-[minmax(0,1fr)_auto_80px] items-center gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground truncate">{r.label}</span>
                  <span className="block text-xs text-[color:var(--nb-muted)]">{placeStock(r.variant, 'warehouse')} in {whName}</span>
                </span>
                <span className="text-sm font-black mp-mono text-right whitespace-nowrap">
                  <span className={cn(road <= 0 && 'text-[color:var(--destructive)]')}>{road}</span>
                  {n > 0 && <span> → {road + n}</span>}
                </span>
                <QtyInput value={edited[r.variant.id] ?? String(suggested(r))} label={`How many ${r.label} to bring to the road`}
                  onChange={v => setEdited(e => ({ ...e, [r.variant.id]: v }))} />
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" onClick={save} disabled={!total} className="mp-btn-primary w-full h-12 rounded-lg text-base font-black disabled:opacity-40">
        {total ? `Bring ${total} to the road` : 'Nothing to bring'}
      </button>
    </Sheet>
  );
}

function RecountSheet({ rows, name, actor, onClose, adjust }: { rows: Row[]; name: (p: StockPlace) => string; actor: string; onClose: () => void; adjust: Adjust }) {
  const [place, setPlace] = useState<StockPlace>('warehouse');
  const [count, setCount] = useState<Record<string, string>>({});
  async function save() {
    let changed = 0;
    for (const r of rows) {
      const typed = count[r.variant.id];
      if (typed === undefined || typed === '') continue;
      const delta = parseInt(typed, 10) - placeStock(r.variant, place);
      if (delta !== 0) { await adjust(r.variant.id, r.product.id, r.variant.name, delta, 'counting_error', 'Recount', actor, place); changed++; }
    }
    toast.success(changed ? `${changed} count${changed > 1 ? 's' : ''} corrected` : 'All counts match');
    onClose();
  }
  return (
    <Sheet title={`Recount ${name(place)}`} onClose={onClose}>
      <div className="flex gap-2">
        {(['warehouse', 'road'] as StockPlace[]).map(pl => (
          <button key={pl} type="button" onClick={() => { setPlace(pl); setCount({}); }} aria-pressed={place === pl}
            className={cn('mp-chip flex-1 min-h-11 rounded-lg text-sm font-bold', place === pl && 'is-on')}>{name(pl)}</button>
        ))}
      </div>
      <p className="text-sm text-[color:var(--nb-muted)]">Type what you counted. Only what changes is logged, as {actor}.</p>
      <ul className="mp-history">
        {rows.map(r => (
          <li key={r.variant.id} className="flex items-center gap-3 py-2">
            <span className="flex-1 text-sm font-semibold text-foreground truncate">{r.label}</span>
            <span className="text-xs text-[color:var(--nb-muted)]">was {placeStock(r.variant, place)}</span>
            <QtyInput value={count[r.variant.id] ?? String(placeStock(r.variant, place))} label={`Counted ${r.label}`} onChange={v => setCount(c => ({ ...c, [r.variant.id]: v }))} />
          </li>
        ))}
      </ul>
      <button type="button" onClick={save} className="mp-btn-primary w-full h-12 rounded-lg text-base font-black">Save recount</button>
    </Sheet>
  );
}
