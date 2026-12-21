/**
 * AuditTimeline — vertical activity list (sales, undos, sessions, stock moves)
 * Shared by the Stats page and the session detail drawer.
 */

import { Clock } from 'lucide-react';
import { AuditEntry } from '../lib/db';
import { tint } from '../lib/utils';

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  tally_confirmed: { label: 'Sale', color: 'var(--mp-ok)' },
  tally_voided: { label: 'Voided', color: 'var(--mp-danger)' },
  stock_adjusted: { label: 'Adjustment', color: 'var(--mp-warn)' },
  stock_transferred: { label: 'Transfer', color: 'var(--mp-cyan)' },
  session_started: { label: 'Session Start', color: 'var(--mp-accent)' },
  session_ended: { label: 'Session End', color: 'var(--nb-muted)' },
  tally_undo: { label: 'Undo', color: 'var(--mp-danger)' },
};

export type AuditItem = { variantId: string; variantName: string; qty: number };

// Sale / void entries carry their line items in newValue / oldValue — use them to name what was sold
export function auditItems(entry: AuditEntry): AuditItem[] {
  const v = (entry.newValue ?? entry.oldValue) as unknown;
  if (!Array.isArray(v)) return [];
  return v.filter((i): i is AuditItem => !!i && typeof i === 'object' && 'variantName' in i && 'qty' in i);
}

export function auditItemLabel(items: AuditItem[], productOf: (variantId: string) => string | undefined): string {
  return items.map(i => {
    const product = productOf(i.variantId);
    const name = product && product !== i.variantName ? `${product} · ${i.variantName}` : i.variantName;
    return `${name} ×${i.qty}`;
  }).join(', ');
}

export function AuditTimeline({ entries, productOf }: { entries: AuditEntry[]; productOf: (variantId: string) => string | undefined }) {
  if (entries.length === 0) return (
    <div className="text-center py-8">
      <Clock size={24} className="text-[color:var(--nb-muted)] mx-auto mb-2" />
      <p className="text-sm text-[color:var(--nb-muted)]">No activity yet</p>
    </div>
  );
  return (
    <div className="space-y-0">
      {entries.map((entry, i) => {
        const meta = ACTION_LABELS[entry.action] ?? { label: entry.action, color: 'var(--nb-muted)' };
        return (
          <div key={entry.id} className="flex gap-3 pb-4 relative">
            {i < entries.length - 1 && <div className="absolute left-[11px] top-6 bottom-0 w-px bg-[color:var(--nb-line)]" />}
            <div className="w-5 h-5 rounded-full flex-shrink-0 mt-0.5 flex items-center justify-center"
              style={{ background: `${tint(meta.color, 13)}`, border: `1px solid ${tint(meta.color, 25)}` }}>
              <div className="w-1.5 h-1.5 rounded-full" style={{ background: meta.color }} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold" style={{ color: meta.color }}>{meta.label}</span>
                  {(() => {
                    const items = auditItems(entry);
                    // "by X" is already shown below — drop it from the description
                    const suffix = ` by ${entry.actorName}`;
                    const desc = entry.description.endsWith(suffix) ? entry.description.slice(0, -suffix.length) : entry.description;
                    return (<>
                      {items.length > 0 && (
                        <p className="text-base font-bold text-foreground leading-snug mt-0.5">{auditItemLabel(items, productOf)}</p>
                      )}
                      <p className="text-sm text-[color:var(--nb-muted)] leading-snug mt-0.5">{desc}</p>
                    </>);
                  })()}
                  {entry.reason && <span className="text-xs text-[color:var(--nb-muted)] capitalize">Reason: {entry.reason.replace('_', ' ')}</span>}
                </div>
                <span className="text-xs text-[color:var(--nb-muted)] flex-shrink-0">{formatTime(entry.timestamp)}</span>
              </div>
              {entry.actorName && <p className="text-xs text-[color:var(--nb-muted)] mt-0.5">by {entry.actorName}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
