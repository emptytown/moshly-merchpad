/**
 * Stock — everything about stock away from the road, on its own page.
 * It only shows in the bottom bar once the user has created a warehouse (or van, shop…);
 * someone who only sells from the road never sees it.
 */

import { useMemo, useState } from 'react';
import { PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { Product, ProductVariant } from '../lib/db';
import { cn } from '../lib/utils';
import { AddPlaceSheet, Sheet, SheetActions, StockHistory, StockPlace, placeStock, useActorName } from '../components/ProductStock';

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
  const [sheet, setSheet] = useState<null | 'refill'>(null);
  const [open, setOpen] = useState<Product | null>(null);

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

      <button onClick={() => setSheet('refill')} className="mp-btn-primary w-full h-12 rounded-lg text-base font-black flex items-center justify-center gap-2"><PackagePlus size={18} /> Refill the road</button>

      <div className="mp-card px-3 py-2 overflow-x-auto">
        <table className="mp-stock-table text-sm">
          <thead><tr><th>Product</th><th>Road</th><th className="truncate max-w-[90px]">{whName}</th></tr></thead>
          <tbody>
            {products.map(p => {
              const road = p.variants.reduce((s, v) => s + placeStock(v, 'road'), 0);
              const wh = p.variants.reduce((s, v) => s + placeStock(v, 'warehouse'), 0);
              return (
                <tr key={p.id} onClick={() => setOpen(p)} className={cn('cursor-pointer', p.status === 'suspended' && 'opacity-50')}>
                  <td><button type="button" className="font-bold text-left underline decoration-2 underline-offset-4">{p.name}</button></td>
                  <td className={cn(road <= 0 && 'is-low')}>{road}</td>
                  <td>{wh}</td>
                </tr>
              );
            })}
            {products.length === 0 && <tr><td colSpan={3} className="text-[color:var(--nb-muted)]">No products yet.</td></tr>}
          </tbody>
        </table>
        <p className="text-xs text-[color:var(--nb-muted)] pt-2">Tap a product to move or recount it.</p>
      </div>

      <div className="mp-card p-3">
        <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1">History</p>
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
      <SheetActions onCancel={onClose} onConfirm={save} disabled={!total}>
        {total ? `Refill (${total})` : 'Nothing to bring'}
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
      toast.success(counted.length ? `${product.name} recounted` : 'All counts match');
    } else {
      for (const v of vs) { const k = Math.min(n(v), placeStock(v, from)); if (k > 0) await transfer(v.id, product.id, v.name, mode, k); }
      toast.success(`Moved ${moving} to ${name(mode === 'to_road' ? 'road' : 'warehouse')}`);
    }
    onClose();
  }
  const modes: [Mode, string][] = [['to_road', `${name('warehouse')} → Road`], ['to_warehouse', `Road → ${name('warehouse')}`], ['count', 'Recount']];
  return (
    <Sheet title={product.name} onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        {modes.map(([m, t]) => (
          <button key={m} type="button" onClick={() => { setMode(m); setQty({}); }} aria-pressed={mode === m}
            className={cn('mp-chip min-h-11 px-1 rounded-lg text-xs font-bold leading-tight', mode === m && 'is-on')}>{t}</button>
        ))}
      </div>
      {mode === 'count' ? (
        <ul className="mp-history">
          <li className="grid grid-cols-[minmax(0,1fr)_80px_80px] gap-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">
            <span>{vs.length > 1 ? 'Size' : 'Product'}</span><span className="text-center">Road</span><span className="text-center truncate">{name('warehouse')}</span>
          </li>
          {vs.map(v => (
            <li key={v.id} className="grid grid-cols-[minmax(0,1fr)_80px_80px] items-center gap-2 py-2">
              <span className="text-sm font-bold text-foreground truncate">{label(v)}</span>
              {places.map(pl => (
                <QtyInput key={pl} value={qty[`${v.id}:${pl}`] ?? String(placeStock(v, pl))} label={`${label(v)} counted in ${name(pl)}`}
                  onChange={x => setQty(q => ({ ...q, [`${v.id}:${pl}`]: x }))} />
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mp-history">
          <li className="grid grid-cols-[minmax(0,1fr)_auto_auto_80px] gap-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--nb-muted)]">
            <span>{vs.length > 1 ? 'Size' : 'Product'}</span><span className="text-right">Road</span><span className="text-right truncate max-w-[72px]">{name('warehouse')}</span>
            <span className="text-center">Move</span>
          </li>
          {vs.map(v => {
            const road = placeStock(v, 'road'), wh = placeStock(v, 'warehouse'), k = Math.min(n(v), placeStock(v, from));
            const roadAfter = mode === 'to_road' ? road + k : road - k, whAfter = mode === 'to_road' ? wh - k : wh + k;
            return (
              <li key={v.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto_80px] items-center gap-3 py-2">
                <span className="text-sm font-bold text-foreground truncate">{label(v)}</span>
                <span className={cn('text-sm font-black mp-mono text-right', roadAfter <= 0 && 'text-[color:var(--destructive)]')}>{roadAfter}</span>
                <span className="text-sm font-black mp-mono text-right">{whAfter}</span>
                {placeStock(v, from) === 0
                  ? <span className="text-xs text-center text-[color:var(--nb-muted)]">none in {name(from)}</span>
                  : <QtyInput value={qty[v.id] ?? ''} label={`How many ${label(v)} to move`} onChange={x => setQty(q => ({ ...q, [v.id]: x }))} />}
              </li>
            );
          })}
        </ul>
      )}
      {mode === 'count' && <p className="text-xs text-[color:var(--nb-muted)]">Type what you counted. Changes are logged as {actor}.</p>}
      <SheetActions onCancel={onClose} onConfirm={save} disabled={mode === 'count' ? !counted.length : !moving}>
        {mode === 'count' ? (counted.length ? 'Save recount' : 'No change') : moving ? `Move ${moving}` : 'Nothing to move'}
      </SheetActions>
    </Sheet>
  );
}
