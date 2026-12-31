/**
 * DangerZone — destructive settings actions
 * Design: "Neon Ledger" — red-bordered section, two-step confirm per action
 * Actions: Reset Stock, Delete Products, Delete Project, Full Reset, Remove Mock Data
 */

import { useState } from 'react';
import { AlertTriangle, RefreshCw, Trash2, FolderX, Bomb, Eraser, X, ChevronRight, BarChart2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  resetAllStock,
  deleteAllProducts,
  deleteProjectData,
  resetAndDeleteAll,
  removeMockData,
  resetProjectSalesData,
} from '../lib/db';
import { useProjects } from '../contexts/ProjectContext';
import { cn, tint } from '../lib/utils';
import { t } from '../lib/lang';

// ── Confirm Dialog ─────────────────────────────────────────────────────────

interface ConfirmDialogProps {
  action: DangerAction;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function ConfirmDialog({ action, onConfirm, onClose }: ConfirmDialogProps) {
  const [typing, setTyping] = useState('');
  const [running, setRunning] = useState(false);
  const needsTyping = action.confirmWord != null;
  const canConfirm = !needsTyping || typing.trim().toUpperCase() === action.confirmWord?.toUpperCase();

  async function handleConfirm() {
    if (!canConfirm) return;
    setRunning(true);
    try {
      await onConfirm();
      toast.success(action.successMsg);
      onClose();
      if (action.reload) {
        setTimeout(() => window.location.reload(), 800);
      }
    } catch (e) {
      toast.error(t('Operation failed — check console'));
      console.error(e);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 95%, transparent)', backdropFilter: 'blur(10px)' }}>
      <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl animate-slide-up"
        style={{ background: 'var(--nb-paper-2)', border: `1px solid ${tint(action.color, 25)}` }}>

        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
              style={{ background: `${tint(action.color, 8)}` }}>
              <action.icon size={18} style={{ color: action.color }} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[color:var(--nb-ink)]">{action.label}</h2>
              <p className="text-xs text-[color:var(--nb-muted)] mt-0.5 leading-relaxed">{action.description}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-[color:var(--nb-muted)] hover:text-[color:var(--nb-ink)] p-1 flex-shrink-0">
            <X size={16} />
          </button>
        </div>

        {/* Warning box */}
        <div className="mx-5 mb-4 rounded-xl px-3 py-2.5"
          style={{ background: `${tint(action.color, 3)}`, border: `1px solid ${tint(action.color, 15)}` }}>
          <div className="flex items-start gap-2">
            <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" style={{ color: action.color }} />
            <p className="text-xs leading-relaxed" style={{ color: action.color }}>
              {action.warning}
            </p>
          </div>
        </div>

        {/* Type-to-confirm */}
        {needsTyping && (
          <div className="px-5 mb-4">
            <p className="text-xs text-[color:var(--nb-muted)] mb-2">
              {t('Type this word to confirm:')} <span className="font-bold text-[color:var(--nb-ink)]">{action.confirmWord}</span>
            </p>
            <input
              value={typing}
              onChange={e => setTyping(e.target.value)}
              placeholder={action.confirmWord}
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm font-bold text-[color:var(--nb-ink)] bg-[color:var(--nb-paper)] focus:outline-none tracking-widest uppercase"
              style={{ border: `1px solid ${canConfirm && typing ? action.color + '60' : 'var(--nb-line-strong)'}` }}
            />
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onClose}
            className="flex-1 py-3 rounded-xl text-sm font-semibold text-[color:var(--nb-muted)]"
            style={{ border: '1px solid var(--nb-line-strong)' }}>
            {t('Cancel')}
          </button>
          <button
            onClick={handleConfirm}
            disabled={!canConfirm || running}
            className={cn(
              'flex-[2] py-3 rounded-xl text-sm font-black text-[color:var(--nb-on)] flex items-center justify-center gap-2 transition-all',
              !canConfirm || running ? 'opacity-40 cursor-not-allowed' : 'active:scale-98'
            )}
            style={{ background: `linear-gradient(135deg, ${action.color} 0%, ${tint(action.color, 60)} 100%)` }}>
            {running
              ? <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
              : <><action.icon size={14} /> {action.ctaLabel}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Action definitions ─────────────────────────────────────────────────────

interface DangerAction {
  id: string;
  label: string;
  description: string;
  warning: string;
  ctaLabel: string;
  successMsg: string;
  icon: React.ElementType;
  color: string;
  confirmWord?: string;
  reload?: boolean;
  fn: () => Promise<void>;
}

// ── Main Component ─────────────────────────────────────────────────────────

export default function DangerZone() {
  const { activeProject, deleteLocalProject } = useProjects();
  const projectId = activeProject?.id ?? 'default';
  const [activeAction, setActiveAction] = useState<DangerAction | null>(null);

  const DANGER_ACTIONS: DangerAction[] = [
    {
      id: 'reset-sales',
      label: t('Reset Sales Statistics'),
      description: t('Clears all sessions, tally batches, and audit entries for this project. Stock and products are kept.'),
      warning: t('All sales history and audit log entries for this project will be permanently deleted. This cannot be undone.'),
      ctaLabel: t('Reset Sales Data'),
      successMsg: t('Sales data reset'),
      icon: BarChart2,
      color: 'var(--mp-warn)',
      confirmWord: t('RESET'),
      fn: () => resetProjectSalesData(projectId),
    },
    {
      id: 'remove-mock',
      label: t('Remove Mock Data'),
      description: t('Deletes the pre-loaded demo products and shows (T-Shirt, Poster, Vinyl, etc.).'),
      warning: t('Only demo data is removed. Your real products and shows are kept.'),
      ctaLabel: t('Remove Mock Data'),
      successMsg: t('Mock data removed — reloading…'),
      icon: Eraser,
      color: 'var(--mp-warn)',
      reload: true,
      fn: () => removeMockData(projectId),
    },
    {
      id: 'reset-stock',
      label: t('Reset All Stock'),
      description: t(`Resets every variant's current stock back to its initial stock value.`),
      warning: t('All stock counts will be restored to their starting values. Sale history is kept.'),
      ctaLabel: t('Reset Stock'),
      successMsg: t('All stock reset to initial values — reloading…'),
      icon: RefreshCw,
      color: 'var(--mp-warn)',
      confirmWord: t('RESET'),
      reload: true,
      fn: () => resetAllStock(projectId),
    },
    {
      id: 'delete-products',
      label: t('Delete All Products'),
      description: t('Permanently removes every product and all their variants from your account.'),
      warning: t('This cannot be undone. All products and variants will be permanently deleted.'),
      ctaLabel: t('Delete All Products'),
      successMsg: t('All products deleted — reloading…'),
      icon: Trash2,
      color: 'var(--mp-danger)',
      confirmWord: t('DELETE'),
      reload: true,
      fn: () => deleteAllProducts(projectId),
    },
    {
      id: 'delete-project',
      label: t('Delete Project & Data'),
      description: t('Wipes all products, shows, sessions, sales, audit log, and sync queue for this project.'),
      warning: t('All project data will be permanently erased from this device. This cannot be undone.'),
      ctaLabel: t('Delete Project'),
      successMsg: t('Project data deleted — reloading…'),
      icon: FolderX,
      color: 'var(--mp-danger)',
      confirmWord: t('DELETE'),
      reload: true,
      fn: async () => {
        await deleteProjectData(projectId);
        deleteLocalProject(projectId);
      },
    },
    {
      id: 'full-reset',
      label: t('Reset & Delete All'),
      description: t('Full factory reset. Wipes every store, all settings, device ID, and all projects. The app will reload.'),
      warning: t('IRREVERSIBLE. Every byte of MerchPad data on this device will be permanently destroyed.'),
      ctaLabel: t('Factory Reset'),
      successMsg: t('Factory reset complete — reloading…'),
      icon: Bomb,
      color: 'var(--mp-magenta)',
      confirmWord: t('DESTROY'),
      reload: true,
      fn: resetAndDeleteAll,
    },
  ];

  return (
    <>
      <div className="rounded-2xl overflow-hidden"
        style={{ border: '1px solid color-mix(in srgb, var(--mp-danger) 30%, transparent)', background: 'color-mix(in srgb, var(--mp-danger) 3%, transparent)' }}>

        {/* Header */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: 'color-mix(in srgb, var(--mp-danger) 20%, transparent)', background: 'color-mix(in srgb, var(--mp-danger) 6%, transparent)' }}>
          <AlertTriangle size={15} className="text-[color:var(--mp-danger)]" />
          <span className="text-sm font-black text-[color:var(--mp-danger)] uppercase tracking-wider">{t('Danger Zone')}</span>
        </div>

        {/* Action list */}
        <div className="divide-y" style={{ borderColor: 'color-mix(in srgb, var(--mp-danger) 10%, transparent)' }}>
          {DANGER_ACTIONS.map((action) => (
            <button
              key={action.id}
              onClick={() => setActiveAction(action)}
              className="w-full flex items-center gap-3 px-4 py-3.5 text-left transition-all hover:bg-[color:color-mix(in_srgb,_var(--mp-danger)_4%,_transparent)] group">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                style={{ background: `${tint(action.color, 7)}` }}>
                <action.icon size={15} style={{ color: action.color }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[color:var(--nb-ink)]">{action.label}</p>
                <p className="text-xs text-[color:var(--nb-muted)] truncate">{action.description}</p>
              </div>
              <ChevronRight size={14} className="text-[color:var(--nb-muted)] flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
          ))}
        </div>
      </div>

      {/* Confirm dialog */}
      {activeAction && (
        <ConfirmDialog
          action={activeAction}
          onConfirm={activeAction.fn}
          onClose={() => setActiveAction(null)}
        />
      )}
    </>
  );
}
