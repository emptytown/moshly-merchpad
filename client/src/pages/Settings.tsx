/**
 * Settings — app configuration screen
 * Design: "Neon Ledger" — dark glass cards, toggle controls
 * Features: Projects picker, undo toggle, stock thresholds, rep name, device info
 */

import { useState } from 'react';
import { toast } from 'sonner';
import { Smartphone, User, RotateCcw, BarChart3, Info, Layers, ChevronRight, Package, Palette, Sun, Moon, DollarSign, TrendingUp, AlertTriangle, X } from 'lucide-react';
import { useMerchPad } from '../contexts/MerchPadContext';
import { useProjects } from '../contexts/ProjectContext';
import { setSetting, resetProjectSalesData } from '../lib/db';
import { Switch } from '../components/ui/switch';
import { Slider } from '../components/ui/slider';
import ProjectsSettings from './ProjectsSettings';
import DangerZone from '../components/DangerZone';
import TeamEditor from '../components/TeamEditor';
import { AddPlaceSheet, useWarehouseSetting } from '../components/ProductStock';
import { useTheme, SKIN_NAMES } from '../contexts/ThemeContext';
import { hubLinkTarget } from '../lib/shell';

const HUB_URL = (import.meta.env.VITE_MOSHLY_HUB_URL as string | undefined) ?? 'https://moshly.io';
import { tint } from '../lib/utils';
import { t } from '../lib/lang';

type SettingsView = 'main' | 'projects';

export default function Settings() {
  const { skin, mode } = useTheme();
  const { state, dispatch } = useMerchPad();
  const { settings, deviceId, repName } = state;
  const setWarehouse = useWarehouseSetting();
  const [addingPlace, setAddingPlace] = useState(false);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const warehouseUnits = state.products.reduce((s, p) => s + p.variants.reduce((sum, v) => sum + (v.warehouseStock ?? 0), 0), 0);
  async function toggleWarehouse(on: boolean) {
    if (on) { setAddingPlace(true); return; }
    if (warehouseUnits > 0) { toast.error(t('{name} still holds stock ({n}). Move it to the road or recount to 0 first.', { name: settings.warehouseName, n: warehouseUnits })); return; }
    await setWarehouse(false);
    toast.success(t('{name} hidden', { name: settings.warehouseName }));
  }
  const { activeProject, localProjects } = useProjects();

  const projectId = activeProject?.id ?? 'default';
  const [localRepName, setLocalRepName] = useState(repName);
  const [view, setView] = useState<SettingsView>('main');
  const [isResetStatsConfirmOpen, setIsResetStatsConfirmOpen] = useState(false);
  const [isResettingStats, setIsResettingStats] = useState(false);

  async function saveRepName() {
    await setSetting(projectId, 'repName', localRepName);
    dispatch({ type: 'SET_REP_NAME', payload: localRepName });
    toast.success(t('Name saved'));
  }

  async function toggleUndo(val: boolean) {
    await setSetting(projectId, 'undoEnabled', val);
    dispatch({ type: 'SET_SETTINGS', payload: { undoEnabled: val } });
  }

  async function toggleRequireTransferNote(val: boolean) {
    if (!activeProject) return;
    await setSetting(activeProject.id, 'requireTransferNote', val);
    dispatch({ type: 'SET_SETTINGS', payload: { requireTransferNote: val } });
  }

  async function handleResetStatistics() {
    if (!activeProject) return;
    setIsResettingStats(true);
    try {
      await resetProjectSalesData(activeProject.id);
      toast.success(t('Statistics reset to zero'), { description: t('All sales history for "{name}" has been cleared.', { name: activeProject.name }) });
      setIsResetStatsConfirmOpen(false);
    } catch (err) {
      console.error(`[Settings] Failed to reset statistics for project ${activeProject.id}:`, err);
      toast.error(t('Reset failed — please try again'));
    } finally {
      setIsResettingStats(false);
    }
  }

  if (view === 'projects') {
    return (
      <div className="min-h-full animate-fade-in">
        <div className="px-4 pt-4">
          <button onClick={() => setView('main')}
            className="flex items-center gap-1 text-xs font-semibold text-[color:var(--mp-accent)] hover:text-[color:var(--mp-accent)] mb-5 transition-colors">
            {t('← Back to Settings')}
          </button>
        </div>
        <ProjectsSettings />
      </div>
    );
  }

  return (
    <div className="mp-settings min-h-full animate-fade-in">
      {/* Header */}
      <div className="px-4 pt-4 pb-4">
        <p className="text-xs font-semibold text-[color:var(--mp-accent)] uppercase tracking-widest mb-1">{t('Settings')}</p>
        <h1 className="m-title">
          {t('Configuration')}
        </h1>
      </div>

      <div className="px-4 space-y-7 pb-8">

        {/* Projects — prominent entry point */}
        <button onClick={() => setView('projects')}
          className="w-full mp-card p-4 flex items-center gap-3 text-left hover:border-[color:var(--mp-accent)] transition-colors">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: activeProject ? `${tint(activeProject.color, 8)}` : 'color-mix(in srgb, var(--mp-accent) 12%, transparent)' }}>
            <Layers size={18} style={{ color: activeProject?.color ?? 'var(--mp-accent)' }} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Projects')}</p>
            <p className="text-xs text-[color:var(--nb-muted)]">
              {activeProject
                ? <><span style={{ color: activeProject.color }}>{activeProject.name}</span> · {t('{n} of 3 projects', { n: localProjects.length })}</>
                : t('No project selected')}
            </p>
          </div>
          <ChevronRight size={16} className="text-[color:var(--nb-muted)] flex-shrink-0" />
        </button>

        {/* Rep name */}
        <div className="mp-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <User size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Sales Rep Name')}</p>
          </div>
          <div className="flex gap-2">
            <input
              value={localRepName}
              onChange={e => setLocalRepName(e.target.value)}
              placeholder={t('Your name')}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg text-sm text-[color:var(--nb-ink)] bg-[color:var(--nb-paper)] border border-[color:var(--nb-line-strong)] focus:border-[color:var(--mp-accent)] focus:outline-none"
            />
            <button onClick={saveRepName}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-[color:var(--nb-on)] mp-btn-primary">
              {t('Save')}
            </button>
          </div>
          <p className="text-xs text-[color:var(--nb-muted)] mt-2">{t('Shown on the tally screen and attached to all audit entries.')}</p>
        </div>

        {/* Active features: off until used, so a road-only seller isn't shown what they don't need */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <Layers size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Active features')}</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm text-[color:var(--nb-ink)] font-semibold">{t('Warehouse or other place')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('Stock kept off the road, moves, recounts and the Stock tab')}</p>
            </div>
            <Switch checked={settings.warehouseEnabled} onCheckedChange={toggleWarehouse} aria-label={t('Warehouse or other place')} />
          </div>
          {settings.warehouseEnabled && (
            <div className="flex gap-2">
              <input
                value={placeName ?? settings.warehouseName}
                onChange={e => setPlaceName(e.target.value)}
                aria-label={t('Name of the place')}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg text-base text-[color:var(--nb-ink)] bg-[color:var(--nb-paper)] border border-[color:var(--nb-line-strong)] focus:border-[color:var(--mp-accent)] focus:outline-none"
              />
              <button
                disabled={placeName === null || !placeName.trim() || placeName.trim() === settings.warehouseName}
                onClick={async () => { await setWarehouse(true, placeName!.trim()); setPlaceName(null); toast.success(t('Renamed')); }}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-[color:var(--nb-on)] mp-btn-primary disabled:opacity-40">
                {t('Rename')}
              </button>
            </div>
          )}
        </div>
        {addingPlace && <AddPlaceSheet onClose={() => setAddingPlace(false)} />}

        {/* Tally settings */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <DollarSign size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Currency')}</p>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-[color:var(--nb-muted)]">{t('Display Currency')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('Default currency for all products')}</p>
            </div>
            <select
              value={settings.currency || 'EUR'}
              onChange={async (e) => {
                const val = e.target.value;
                await setSetting(projectId, 'currency', val);
                dispatch({ type: 'SET_SETTINGS', payload: { currency: val } });
                toast.success(t('Currency set to {val}', { val }));
              }}
              className="bg-[color:var(--nb-paper)] text-[color:var(--nb-ink)] text-sm font-bold rounded-lg border border-[color:var(--nb-line-strong)] px-2 py-1 focus:border-[color:var(--mp-accent)] focus:outline-none"
            >
              <option value="EUR">{t('Euro (€)')}</option>
              <option value="USD">{t('Dollar ($)')}</option>
              <option value="GBP">{t('Pound (£)')}</option>
            </select>
          </div>

          {settings.warehouseEnabled && (<>
          <div className="border-t border-[color:var(--nb-line)] pt-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-[color:var(--nb-muted)]">{t('Default Stock Location')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('Where new product stock is added')}</p>
            </div>
            <select
              value={settings.defaultStockLocation || 'road'}
              onChange={async (e) => {
                const val = e.target.value as 'road' | 'warehouse';
                await setSetting(projectId, 'defaultStockLocation', val);
                dispatch({ type: 'SET_SETTINGS', payload: { defaultStockLocation: val } });
                toast.success(t('Default stock set to {place}', { place: val === 'road' ? t('Road') : settings.warehouseName }));
              }}
              className="bg-[color:var(--nb-paper)] text-[color:var(--nb-ink)] text-sm font-bold rounded-lg border border-[color:var(--nb-line-strong)] px-2 py-1 focus:border-[color:var(--mp-accent)] focus:outline-none"
            >
              <option value="road">{t('Road Stock')}</option>
              <option value="warehouse">{settings.warehouseName}</option>
            </select>
          </div>

          <div className="border-t border-[color:var(--nb-line)] pt-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-[color:var(--nb-muted)]">{t('Require Transfer Note')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('Make notes mandatory for stock transfers')}</p>
            </div>
            <Switch
              checked={settings.requireTransferNote}
              onCheckedChange={toggleRequireTransferNote}
            />
          </div>
          </>)}
        </div>

        {/* Tally settings */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <RotateCcw size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Tally Options')}</p>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-[color:var(--nb-muted)]">{t('Undo Last')}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('Show [UNDO LAST] button on tally screen')}</p>
            </div>
            <Switch
              checked={settings.undoEnabled}
              onCheckedChange={toggleUndo}
            />
          </div>

          <div className="border-t border-[color:var(--nb-line)] pt-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'color-mix(in srgb, var(--mp-ok) 12%, transparent)' }}>
                <span className="text-[10px] font-black text-[color:var(--mp-ok)]">CM</span>
              </div>
              <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Client Mode')}</p>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Require money input')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Shade "Complete Sale" until cash amount is entered')}</p>
              </div>
              <Switch
                checked={settings.requireMoneyInput}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'requireMoneyInput', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { requireMoneyInput: val } });
                }}
              />
            </div>
          </div>

          <div className="border-t border-[color:var(--nb-line)] pt-4 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'color-mix(in srgb, var(--mp-accent) 15%, transparent)' }}>
                <span className="text-[10px] font-black text-[color:var(--mp-accent)]">SB</span>
              </div>
              <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Sticky Bottom Bar')}</p>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Sticky in Tally mode')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Keep Sold / Total bar always visible in Tally mode')}</p>
              </div>
              <Switch
                checked={settings.stickyBarTally}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'stickyBarTally', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { stickyBarTally: val } });
                }}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Sticky in Register mode')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Keep Sold / Total bar always visible in Register mode')}</p>
              </div>
              <Switch
                checked={settings.stickyBarRegister}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'stickyBarRegister', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { stickyBarRegister: val } });
                }}
              />
            </div>
          </div>
        </div>

        {/* Statistics */}
        <div className="mp-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Statistics')}</p>
          </div>
          <p className="text-xs text-[color:var(--nb-muted)]">
            {t('Reset all sales history for {name} to zero.', { name: activeProject?.name ?? t('this project') })}{' '}
            {t('Past sessions, tally batches, and audit entries are cleared. Active sale, stock, and products are untouched.')}
          </p>
          <button
            onClick={() => setIsResetStatsConfirmOpen(true)}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-colors"
            style={{ background: 'color-mix(in srgb, var(--mp-warn) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 30%, transparent)', color: 'var(--mp-warn)' }}>
            <RotateCcw size={14} /> {t('Reset Statistics to Zero')}
          </button>
        </div>

        {/* Register & Cash */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'color-mix(in srgb, var(--mp-danger) 12%, transparent)' }}>
              <span className="text-[10px] font-black text-[color:var(--mp-danger)]">RC</span>
            </div>
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Register & Cash')}</p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Require reason for discounts')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Ask seller to state why a discount was applied')}</p>
              </div>
              <Switch
                checked={settings.requireDiscountReason ?? true}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'requireDiscountReason', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { requireDiscountReason: val } });
                }}
              />
            </div>

            <div className="flex items-center justify-between border-t border-[color:var(--nb-line)] pt-3">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Allow seller debt resolution')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Offer "Seller Debt" option when cash is insufficient')}</p>
              </div>
              <Switch
                checked={settings.allowSellerDebt ?? true}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'allowSellerDebt', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { allowSellerDebt: val } });
                }}
              />
            </div>

            <div className="flex items-center justify-between border-t border-[color:var(--nb-line)] pt-3">
              <div>
                <p className="text-sm text-[color:var(--nb-muted)]">{t('Require reason for seller debt')}</p>
                <p className="text-xs text-[color:var(--nb-muted)]">{t('Ask seller to explain why they accepted the shortfall')}</p>
              </div>
              <Switch
                checked={settings.requireDebtReason ?? true}
                onCheckedChange={async (val) => {
                  await setSetting(projectId, 'requireDebtReason', val);
                  dispatch({ type: 'SET_SETTINGS', payload: { requireDebtReason: val } });
                }}
              />
            </div>
          </div>
        </div>

        {/* Appearance */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <Palette size={15} style={{ color: 'var(--color-mp-accent)' }} />
            <p className="text-sm font-bold" style={{ color: 'var(--color-mp-text-primary)' }}>{t('Appearance')}</p>
          </div>
          <p className="text-sm" style={{ color: 'var(--nb-muted)' }}>
            {t('MerchPad follows the look you pick in Moshly:')}{' '}
            <strong style={{ color: 'var(--nb-ink)' }}>{SKIN_NAMES[skin]} · {mode === 'light' ? t('Day') : t('Night')}</strong>.
          </p>
          <a href={`${HUB_URL}/launcher`} target={hubLinkTarget} className="m-btn w-full no-underline">
            {mode === 'light' ? <Sun size={15} /> : <Moon size={15} />} {t('Change it in Moshly')}
          </a>
        </div>

        {/* Team Editor */}
        <div className="mp-card p-4">
          <TeamEditor />
        </div>

        {/* Stock thresholds */}
        <div className="mp-card p-4 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <BarChart3 size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Stock Stroke Thresholds')}</p>
          </div>
          <p className="text-xs text-[color:var(--nb-muted)]">
            {t('Card border color changes based on remaining stock percentage relative to the snapshot taken at session start.')}
          </p>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-[color:var(--mp-warn)]" />
                  <span className="text-sm text-[color:var(--nb-muted)]">{t('Yellow threshold')}</span>
                </div>
                <span className="text-sm font-bold text-[color:var(--mp-warn)]">
                  {Math.round(settings.stockThresholdYellow * 100)}%
                </span>
              </div>
              <Slider
                value={[settings.stockThresholdYellow * 100]}
                onValueChange={async ([v]) => { dispatch({ type: 'SET_SETTINGS', payload: { stockThresholdYellow: v / 100 } }); await setSetting(projectId, 'stockThresholdYellow', v / 100); }}
                min={10} max={60} step={5}
                className="w-full"
              />
              <p className="text-xs text-[color:var(--nb-muted)] mt-1">{t('Below this % → yellow border')}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-[color:var(--mp-danger)]" />
                  <span className="text-sm text-[color:var(--nb-muted)]">{t('Red threshold')}</span>
                </div>
                <span className="text-sm font-bold text-[color:var(--mp-danger)]">
                  {Math.round(settings.stockThresholdRed * 100)}%
                </span>
              </div>
              <Slider
                value={[settings.stockThresholdRed * 100]}
                onValueChange={async ([v]) => { dispatch({ type: 'SET_SETTINGS', payload: { stockThresholdRed: v / 100 } }); await setSetting(projectId, 'stockThresholdRed', v / 100); }}
                min={1} max={20} step={1}
                className="w-full"
              />
              <p className="text-xs text-[color:var(--nb-muted)] mt-1">{t('Below this % → red border + pulse')}</p>
            </div>
          </div>

          {/* Preview */}
          <div className="flex gap-2 pt-2">
            {[
              { label: t('High'), cls: 'mp-card-stock-high', color: 'var(--mp-ok)' },
              { label: t('Medium'), cls: 'mp-card-stock-medium', color: 'var(--mp-warn)' },
              { label: t('Low'), cls: 'mp-card-stock-low', color: 'var(--mp-danger)' },
            ].map(({ label, cls, color }) => (
              <div key={label} className={`flex-1 mp-card ${cls} py-2 text-center`}>
                <p className="text-xs font-bold" style={{ color }}>{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Device info */}
        <div className="mp-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Smartphone size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Device')}</p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[color:var(--nb-muted)]">{t('Device ID')}</span>
              <span className="text-xs text-[color:var(--nb-muted)] font-mono">{deviceId.slice(0, 8)}…</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[color:var(--nb-muted)]">{t('Auth')}</span>
              <span className="text-xs text-[color:var(--mp-warn)]">{t('Auth-free (MVP)')}</span>
            </div>
          </div>
        </div>

        {/* About */}
        <div className="mp-card p-4">
          <div className="flex items-center gap-2 mb-2">
            <Info size={15} className="text-[color:var(--mp-accent)]" />
            <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('About MerchPad')}</p>
          </div>
          <p className="text-xs text-[color:var(--nb-muted)] leading-relaxed">
            {t('MerchPad is an offline-first merchandise sales tool for live shows. Part of the Moshly ecosystem. All data is stored locally on this device and syncs to the backend when online.')}
          </p>
          <p className="text-xs text-[color:var(--nb-muted)] mt-2">{t('Version {n}', { n: '2.0.0' })}</p>
        </div>

        {/* Danger Zone */}
        <DangerZone />

      </div>

      {/* Reset Statistics Confirmation Modal */}
      {isResetStatsConfirmOpen && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'color-mix(in srgb, var(--nb-paper) 92%, transparent)', backdropFilter: 'blur(8px)' }}>
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl animate-slide-up"
            style={{ background: 'var(--nb-paper-2)', border: '1px solid color-mix(in srgb, var(--mp-warn) 30%, transparent)' }}>
            <div className="flex items-start justify-between p-5 pb-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
                  style={{ background: 'color-mix(in srgb, var(--mp-warn) 12%, transparent)' }}>
                  <RotateCcw size={18} className="text-[color:var(--mp-warn)]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[color:var(--nb-ink)]">{t('Reset Statistics?')}</h2>
                  <p className="text-xs text-[color:var(--nb-muted)] mt-0.5">{t('For: {name}', { name: activeProject?.name ?? t('this project') })}</p>
                </div>
              </div>
              <button onClick={() => setIsResetStatsConfirmOpen(false)}
                className="text-[color:var(--nb-muted)] hover:text-[color:var(--nb-ink)] p-1 flex-shrink-0">
                <X size={16} />
              </button>
            </div>

            <div className="mx-5 mb-4 rounded-xl px-3 py-2.5"
              style={{ background: 'color-mix(in srgb, var(--mp-warn) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--mp-warn) 20%, transparent)' }}>
              <div className="flex items-start gap-2">
                <AlertTriangle size={13} className="text-[color:var(--mp-warn)] flex-shrink-0 mt-0.5" />
                <p className="text-xs text-[color:var(--mp-warn)] leading-relaxed">
                  {t('Past sessions, tally batches, and audit entries will be permanently deleted. Any active sale in progress, stock counts, and products are unaffected.')}
                </p>
              </div>
            </div>

            <div className="flex gap-2 px-5 pb-5">
              <button onClick={() => setIsResetStatsConfirmOpen(false)}
                className="flex-1 py-3 rounded-xl text-sm font-semibold text-[color:var(--nb-muted)]"
                style={{ border: '1px solid var(--nb-line-strong)' }}>
                {t('Cancel')}
              </button>
              <button
                onClick={handleResetStatistics}
                disabled={isResettingStats}
                className="flex-[2] py-3 rounded-xl text-sm font-black text-[color:var(--nb-paper)] flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                style={{ background: 'var(--mp-warn-fill)' }}>
                {isResettingStats
                  ? <div className="w-4 h-4 rounded-full border-2 border-[color:var(--nb-paper)] border-t-transparent animate-spin" />
                  : <><RotateCcw size={14} /> {t('Reset to Zero')}</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
