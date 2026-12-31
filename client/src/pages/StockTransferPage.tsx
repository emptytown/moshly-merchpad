/**
 * StockTransferPage — full-page version of the StockTransferModal drawer
 * Route: /transfer?id=<productId>
 */

import { useState, useMemo, useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import { Warehouse, Truck, ArrowRight, Plus, Minus, ChevronsRight, RotateCcw, FileText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { t } from '../lib/lang';

type Direction = 'to_road' | 'to_warehouse';

export default function StockTransferPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const productId = new URLSearchParams(search).get('id');

  const { state, transferStock } = useMerchPad();
  const { settings, products } = state;

  const product = productId ? products.find(p => p.id === productId) : undefined;

  useEffect(() => {
    if (productId && !state.isLoading && !product) {
      navigate('/');
    }
  }, [productId, product, state.isLoading, navigate]);

  const [direction, setDirection] = useState<Direction>('to_road');
  const [qtys, setQtys] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  // Re-initialise qtys when product loads (handles async context boot)
  useEffect(() => {
    if (product) {
      setQtys(Object.fromEntries(product.variants.map(v => [v.id, 0])));
    }
  }, [product?.id]);

  function sourceStock(vid: string) {
    const v = product?.variants.find(x => x.id === vid);
    if (!v) return 0;
    return direction === 'to_road' ? (v.warehouseStock ?? 0) : (v.roadStock ?? v.currentStock);
  }

  function setQty(id: string, val: number) {
    setQtys(prev => ({ ...prev, [id]: Math.max(0, Math.min(val, sourceStock(id))) }));
  }

  function setMax(id: string) {
    setQtys(prev => ({ ...prev, [id]: sourceStock(id) }));
  }

  function clearAll() {
    if (!product) return;
    setQtys(Object.fromEntries(product.variants.map(v => [v.id, 0])));
  }

  function fillAll() {
    if (!product) return;
    setQtys(Object.fromEntries(product.variants.map(v => [v.id, sourceStock(v.id)])));
  }

  function switchDirection(d: Direction) {
    setDirection(d);
    if (product) setQtys(Object.fromEntries(product.variants.map(v => [v.id, 0])));
  }

  const totalUnits = useMemo(() => Object.values(qtys).reduce((s, q) => s + q, 0), [qtys]);
  const hasAny = totalUnits > 0;
  const noteRequired = settings.requireTransferNote;
  const canSubmit = hasAny && (!noteRequired || note.trim().length > 0);

  async function handleTransfer() {
    if (!product) return;
    const transfers = product.variants.filter(v => (qtys[v.id] ?? 0) > 0);
    if (transfers.length === 0) { toast.error(t('Set at least one quantity')); return; }
    if (noteRequired && !note.trim()) { toast.error(t('Please enter a note')); return; }

    setLoading(true);
    try {
      for (const v of transfers) {
        await transferStock(v.id, product.id, v.name, direction, qtys[v.id], note.trim());
      }
      const label = direction === 'to_road' ? t('WH → Road') : t('Road → WH');
      toast.success(t(totalUnits === 1 ? 'Transferred 1 unit ({way})' : 'Transferred {n} units ({way})', { n: totalUnits, way: label }));
      navigate('/');
    } finally {
      setLoading(false);
    }
  }

  if (state.isLoading || !product) {
    return null;
  }

  return (
    <div className="h-full flex flex-col bg-background">

      {/* Header */}
      <div
        className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 z-10"
        style={{ background: 'var(--background)' }}
      >
        <div className="min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{product.name}</h1>
          <p className="text-xs text-muted-foreground">{t('Stock Transfer')}</p>
        </div>
        <button
          onClick={() => navigate('/')}
          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors flex-shrink-0 ml-3"
          aria-label={t('Close')}
        >
          <X size={18} />
        </button>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">

        {/* Direction picker */}
        <div className="grid grid-cols-2 gap-2">
          {(['to_road', 'to_warehouse'] as Direction[]).map(d => {
            const active = direction === d;
            const isToRoad = d === 'to_road';
            return (
              <button
                key={d}
                onClick={() => switchDirection(d)}
                className="relative flex flex-col items-center gap-1.5 rounded-xl p-2.5 transition-all"
                style={{
                  border: active
                    ? `2px solid ${isToRoad ? 'var(--mp-accent)' : 'var(--mp-warn)'}`
                    : '2px solid var(--border)',
                  background: active
                    ? isToRoad ? 'color-mix(in srgb, var(--mp-accent) 8%, transparent)' : 'color-mix(in srgb, var(--mp-warn) 8%, transparent)'
                    : 'var(--muted)',
                }}
              >
                {active && (
                  <div
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full"
                    style={{ background: isToRoad ? 'var(--mp-accent)' : 'var(--mp-warn)' }}
                  />
                )}
                <div className="flex items-center gap-1.5">
                  {isToRoad ? (
                    <>
                      <Warehouse size={24} className={active ? 'text-primary' : 'text-muted-foreground'} />
                      <ArrowRight size={13} className={active ? 'text-primary' : 'text-muted-foreground'} />
                      <Truck size={24} className={active ? 'text-primary' : 'text-muted-foreground'} />
                    </>
                  ) : (
                    <>
                      <Truck size={24} className={active ? 'text-amber-500' : 'text-muted-foreground'} />
                      <ArrowRight size={13} className={active ? 'text-amber-500' : 'text-muted-foreground'} />
                      <Warehouse size={24} className={active ? 'text-amber-500' : 'text-muted-foreground'} />
                    </>
                  )}
                </div>
                <span
                  className="text-xs font-bold tracking-wide"
                  style={{ color: active ? (isToRoad ? 'var(--mp-accent)' : 'var(--mp-warn)') : 'var(--muted-foreground)' }}
                >
                  {isToRoad ? t('Warehouse → Road') : t('Road → Warehouse')}
                </span>
                <span className="text-[10px] text-muted-foreground text-center leading-tight">
                  {isToRoad ? t('Load van for the show') : t('Return unsold stock')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quick actions */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('Variants')}</span>
          <div className="flex gap-2">
            <button
              onClick={fillAll}
              className="flex items-center gap-1 text-xs font-semibold text-primary hover:opacity-80 transition-opacity"
            >
              <ChevronsRight size={12} /> {t('Move all')}
            </button>
            <span className="text-muted-foreground/40 text-xs">·</span>
            <button
              onClick={clearAll}
              className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <RotateCcw size={11} /> {t('Clear')}
            </button>
          </div>
        </div>

        {/* Variant rows */}
        <div className="space-y-2">
          {product.variants.map(v => {
            const src = sourceStock(v.id);
            const qty = qtys[v.id] ?? 0;
            const wh = v.warehouseStock ?? 0;
            const road = v.roadStock ?? v.currentStock;
            const newWH = direction === 'to_road' ? wh - qty : wh + qty;
            const newRoad = direction === 'to_road' ? road + qty : road - qty;
            const exhausted = src === 0;

            return (
              <div
                key={v.id}
                className="rounded-xl p-2.5 space-y-2"
                style={{ background: 'var(--muted)', opacity: exhausted ? 0.5 : 1 }}
              >
                {/* Variant name + stock badges */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground truncate">{v.name}</span>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded text-primary"
                      style={{ background: 'color-mix(in srgb, var(--mp-accent) 12%, transparent)' }}>{t('WH {wh}', { wh })}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded text-green-500"
                      style={{ background: 'color-mix(in srgb, var(--mp-ok) 12%, transparent)' }}>{t('Road {road}', { road })}</span>
                  </div>
                </div>

                {/* Stepper + Max */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setQty(v.id, qty - 1)}
                    disabled={qty === 0}
                    className="w-11 h-11 rounded-xl flex items-center justify-center active:scale-95 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors flex-shrink-0"
                    style={{ border: '1px solid var(--border)', background: 'var(--background)' }}
                  >
                    <Minus size={18} />
                  </button>

                  <input
                    type="number"
                    min={0}
                    max={src}
                    value={qty === 0 ? '' : qty}
                    placeholder="0"
                    disabled={exhausted}
                    onChange={e => setQty(v.id, parseInt(e.target.value) || 0)}
                    className="flex-1 h-11 text-center text-base font-bold rounded-lg outline-none focus:ring-1 ring-primary bg-transparent text-foreground"
                    style={{ border: '1px solid var(--border)', background: 'var(--background)' }}
                  />

                  <button
                    onClick={() => setQty(v.id, qty + 1)}
                    disabled={qty >= src || exhausted}
                    className="w-11 h-11 rounded-xl flex items-center justify-center active:scale-95 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors flex-shrink-0"
                    style={{ border: '1px solid var(--border)', background: 'var(--background)' }}
                  >
                    <Plus size={18} />
                  </button>

                  <button
                    onClick={() => setMax(v.id)}
                    disabled={exhausted || qty === src}
                    className="px-3 h-11 rounded-xl text-xs font-bold transition-colors disabled:opacity-30 flex-shrink-0"
                    style={{ border: '1px solid var(--border)', background: 'var(--background)', color: 'var(--muted-foreground)' }}
                  >
                    {t('Max')}
                  </button>
                </div>

                {/* After-transfer preview */}
                {qty > 0 && (
                  <div className="flex items-center gap-2 text-[11px] font-medium pt-1 border-t"
                    style={{ borderColor: 'var(--border)' }}>
                    <span className="text-muted-foreground">{t('After:')}</span>
                    <span className="text-primary">{t('WH {newWH}', { newWH })}</span>
                    <ArrowRight size={10} className="text-muted-foreground/40" />
                    <span className="text-green-500">{t('Road {newRoad}', { newRoad })}</span>
                  </div>
                )}

                {exhausted && (
                  <p className="text-[11px] text-muted-foreground">
                    {direction === 'to_road' ? t('No warehouse stock available') : t('No road stock available')}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Note */}
        <div>
          <div className="flex items-center gap-1.5 mb-2.5">
            <FileText size={15} className="text-muted-foreground" />
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              {t('Transfer Note')} {noteRequired && <span className="text-red-500">*</span>}
            </span>
          </div>
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={noteRequired ? t('Required reason for transfer...') : t('Optional transfer note...')}
            className="w-full bg-muted border border-border rounded-xl p-3.5 text-sm focus:ring-1 ring-primary outline-none resize-none transition-all"
            rows={2}
          />
        </div>

      </div>

      {/* Fixed footer */}
      <div className="flex-shrink-0 flex flex-col gap-2 p-4 border-t border-border">
        {hasAny && (
          <div className="flex items-center justify-between text-sm px-1">
            <span className="text-muted-foreground">{t('Total moving')}</span>
            <span className="font-bold text-foreground mp-mono">{t(totalUnits === 1 ? '1 unit' : '{n} units', { n: totalUnits })}</span>
          </div>
        )}
        <div className="flex gap-2">
          <button
            onClick={() => navigate('/')}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
            style={{ border: '1px solid var(--border)' }}
          >
            {t('Cancel')}
          </button>
          <Button
            onClick={handleTransfer}
            disabled={!canSubmit || loading}
            className="flex-[2] font-bold text-[color:var(--nb-on)]"
            style={{
              background: canSubmit
                ? direction === 'to_road'
                  ? 'var(--mp-primary-fill)'
                  : 'var(--mp-warn-fill)'
                : undefined,
            }}
          >
            {loading
              ? t('Transferring…')
              : !hasAny
                ? t('Set quantities above')
                : noteRequired && !note.trim()
                  ? t('Note required')
                  : `${direction === 'to_road' ? t('Load Van') : t('Return to WH')} · ${t(totalUnits === 1 ? '1 unit' : '{n} units', { n: totalUnits })}`}
          </Button>
        </div>
      </div>

    </div>
  );
}
