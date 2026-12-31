/**
 * TeamSection — shows active team members with personal sales stats in MerchOffice
 * Design: "Neon Ledger" — dark glass cards, stat chips
 */
import { useEffect, useState } from 'react';
import { Users, TrendingUp, Clock, ShoppingBag, DollarSign } from 'lucide-react';
import { useMerchPad } from '../contexts/MerchPadContext';
import { TeamMember } from '../lib/db';
import { t } from '../lib/lang';

interface MemberStats {
  shifts: number;
  hoursWorked: number;
  totalItems: number;
  totalRevenue: number;
}

export default function TeamSection({ onEditMember }: { onEditMember?: (m: TeamMember) => void } = {}) {
  const { state, getTeamMemberStats } = useMerchPad();
  const { teamMembers, settings } = state;
  const currency = settings.currency ?? 'EUR';
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€';
  const active = teamMembers.filter(m => m.active);

  const [stats, setStats] = useState<Record<string, MemberStats>>({});

  useEffect(() => {
    if (active.length === 0) return;
    let cancelled = false;
    async function loadStats() {
      const results: Record<string, MemberStats> = {};
      await Promise.all(
        active.map(async m => {
          results[m.id] = await getTeamMemberStats(m.id);
        })
      );
      if (!cancelled) setStats(results);
    }
    loadStats();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamMembers]);

  if (active.length === 0) return null;

  return (
    <div>
      <div className="flex items-center gap-1.5 mb-2">
        <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">{t('Team')}</p>
        <span className="text-[10px] text-[color:var(--nb-muted)]">{t('· {n} active', { n: active.length })}</span>
      </div>
      <div className="space-y-2">
        {active.map(member => {
          const s = stats[member.id];
          return (
            <MemberCard key={member.id} member={member} stats={s} onEdit={onEditMember} symbol={symbol} />
          );
        })}
      </div>
    </div>
  );
}

function MemberCard({ member, stats, onEdit, symbol }: { member: TeamMember; stats?: MemberStats; onEdit?: (m: TeamMember) => void, symbol: string }) {
  const initials = member.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="mp-card p-3" onClick={() => onEdit?.(member)} style={onEdit ? { cursor: 'pointer' } : {}}>
      <div className="flex items-center gap-3 mb-2.5">
        {/* Avatar */}
        <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-sm font-bold"
          style={{ background: 'color-mix(in srgb, var(--mp-accent) 20%, transparent)', color: 'var(--mp-accent)' }}>
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-[color:var(--nb-ink)] truncate">{member.name}</p>
          {member.phone && <p className="text-xs text-[color:var(--nb-muted)] truncate">{member.phone}</p>}
        </div>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-[color:var(--mp-ok)] bg-[color:var(--mp-ok)]/10">{t('Active')}</span>
        {member.totalDebt && member.totalDebt > 0 ? (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-[color:var(--mp-danger)] bg-[color:var(--mp-danger)]/10">−{symbol}{member.totalDebt.toFixed(0)}</span>
        ) : null}
      </div>

      {/* Stats row */}
      {stats ? (
        <div className="grid grid-cols-4 gap-1.5">
          <StatChip
            icon={<ShoppingBag size={10} />}
            label={t('Shifts')}
            value={String(stats.shifts)}
            color="var(--mp-accent)"
          />
          <StatChip
            icon={<Clock size={10} />}
            label={t('Hours')}
            value={stats.hoursWorked > 0 ? stats.hoursWorked.toFixed(1) : '—'}
            color="var(--mp-cyan)"
          />
          <StatChip
            icon={<TrendingUp size={10} />}
            label={t('Items')}
            value={stats.totalItems > 0 ? String(stats.totalItems) : '—'}
            color="var(--mp-ok)"
          />
          <StatChip
            icon={<DollarSign size={10} />}
            label={t('Revenue')}
            value={stats.totalRevenue > 0 ? `${symbol}${stats.totalRevenue % 1 === 0 ? stats.totalRevenue : stats.totalRevenue.toFixed(0)}` : '—'}
            color="var(--mp-warn)"
          />
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-1.5">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="h-10 rounded-lg animate-pulse" style={{ background: 'color-mix(in srgb, var(--nb-ink) 4%, transparent)' }} />
          ))}
        </div>
      )}
    </div>
  );
}

function StatChip({ icon, label, value, color }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-1.5 px-1 rounded-lg gap-0.5"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 50%, transparent)', border: '1px solid color-mix(in srgb, var(--nb-ink) 5%, transparent)' }}>
      <span style={{ color }} className="opacity-70">{icon}</span>
      <span className="text-sm font-bold mp-mono" style={{ color }}>{value}</span>
      <span className="text-[9px] text-[color:var(--nb-muted)] uppercase tracking-wider">{label}</span>
    </div>
  );
}
