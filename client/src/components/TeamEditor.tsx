/**
 * TeamEditor — manage team members in Settings
 * Design: "Neon Ledger" — dark glass cards, right-drawer form
 */
import { useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Users, Plus, Pencil, Trash2, Phone, Mail, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { useMerchPad } from '../contexts/MerchPadContext';
import { TeamMember } from '../lib/db';
import { RightDrawer } from './RightDrawer';
import { Switch } from './ui/switch';
import { t } from '../lib/lang';

const EMPTY: Omit<TeamMember, 'id' | 'createdAt' | 'updatedAt'> = {
  name: '',
  phone: '',
  email: '',
  active: true,
};

export default function TeamEditor() {
  const { state, saveTeamMember, deleteTeamMember } = useMerchPad();
  const { teamMembers } = state;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  function openNew() {
    setEditing(null);
    setForm(EMPTY);
    setDrawerOpen(true);
  }

  function openEdit(m: TeamMember) {
    setEditing(m);
    setForm({ name: m.name, phone: m.phone ?? '', email: m.email ?? '', active: m.active });
    setDrawerOpen(true);
  }

  async function handleSave() {
    if (!form.name.trim()) { toast.error(t('Name is required')); return; }
    const now = new Date().toISOString();
    const member: TeamMember = editing
      ? { ...editing, ...form, phone: form.phone || undefined, email: form.email || undefined, updatedAt: now }
      : { id: uuidv4(), ...form, phone: form.phone || undefined, email: form.email || undefined, createdAt: now, updatedAt: now };
    await saveTeamMember(member);
    toast.success(editing ? t('{name} updated', { name: member.name }) : t('{name} added to team', { name: member.name }));
    setDrawerOpen(false);
  }

  async function handleDelete(id: string) {
    await deleteTeamMember(id);
    toast.success(t('Team member removed'));
    setConfirmDelete(null);
  }

  const active = teamMembers.filter(m => m.active);
  const inactive = teamMembers.filter(m => !m.active);

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users size={15} className="text-[color:var(--mp-accent)]" />
          <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Team')}</p>
          <span className="text-xs text-[color:var(--nb-muted)]">{t('{n} active', { n: active.length })}</span>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[color:var(--nb-on)] mp-btn-primary"
        >
          <Plus size={12} /> {t('Add Member')}
        </button>
      </div>

      {/* Active members */}
      {active.length > 0 && (
        <div className="space-y-1.5">
          {active.map(m => (
            <MemberRow key={m.id} member={m} onEdit={openEdit} onDelete={setConfirmDelete} />
          ))}
        </div>
      )}

      {/* Inactive members */}
      {inactive.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mt-2">{t('Inactive')}</p>
          {inactive.map(m => (
            <MemberRow key={m.id} member={m} onEdit={openEdit} onDelete={setConfirmDelete} />
          ))}
        </div>
      )}

      {teamMembers.length === 0 && (
        <div className="mp-card p-4 text-center">
          <Users size={20} className="text-[color:var(--nb-muted)] mx-auto mb-2" />
          <p className="text-sm text-[color:var(--nb-muted)]">{t('No team members yet')}</p>
          <p className="text-xs text-[color:var(--nb-muted)] mt-1">{t('Add members to track personal sales stats')}</p>
        </div>
      )}

      {/* Edit / Create Drawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? t('Edit Member') : t('New Team Member')}
        subtitle={editing ? editing.name : t('Fill in the details below')}
      >
        <div className="min-h-0 p-3 space-y-4 overflow-y-auto">
          {/* Name */}
          <div>
            <label className="block text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1.5">{t('Name *')}</label>
            <input
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder={t('Full name')}
              className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder-[color:var(--nb-muted)] outline-none focus:ring-1 focus:ring-[color:var(--mp-accent)]"
              style={{ background: 'color-mix(in srgb, var(--nb-paper) 60%, transparent)', border: '1px solid var(--nb-line-strong)' }}
            />
          </div>

          {/* Phone */}
          <div>
            <label className="block text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1.5">
              <Phone size={10} className="inline mr-1" />{t('Phone')}
            </label>
            <input
              value={form.phone}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
              placeholder="+1 555 000 0000"
              type="tel"
              className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder-[color:var(--nb-muted)] outline-none focus:ring-1 focus:ring-[color:var(--mp-accent)]"
              style={{ background: 'color-mix(in srgb, var(--nb-paper) 60%, transparent)', border: '1px solid var(--nb-line-strong)' }}
            />
          </div>

          {/* Email */}
          <div>
            <label className="block text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider mb-1.5">
              <Mail size={10} className="inline mr-1" />{t('Email')}
            </label>
            <input
              value={form.email}
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              placeholder="name@example.com"
              type="email"
              className="w-full px-3 py-2.5 rounded-xl text-sm text-[color:var(--nb-ink)] placeholder-[color:var(--nb-muted)] outline-none focus:ring-1 focus:ring-[color:var(--mp-accent)]"
              style={{ background: 'color-mix(in srgb, var(--nb-paper) 60%, transparent)', border: '1px solid var(--nb-line-strong)' }}
            />
          </div>

          {/* Active toggle */}
          <div className="flex items-center justify-between py-2 px-3 rounded-xl" style={{ background: 'color-mix(in srgb, var(--nb-paper) 40%, transparent)', border: '1px solid var(--nb-line-strong)' }}>
            <div className="flex items-center gap-2">
              {form.active ? <UserCheck size={14} className="text-[color:var(--mp-ok)]" /> : <UserX size={14} className="text-[color:var(--nb-muted)]" />}
              <span className="text-sm text-[color:var(--nb-ink)]">{t('Active')}</span>
              <span className="text-xs text-[color:var(--nb-muted)]">{form.active ? t('Appears in Office team section') : t('Hidden from active roster')}</span>
            </div>
            <Switch
              checked={form.active}
              onCheckedChange={val => setForm(f => ({ ...f, active: val }))}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-2 p-3 border-t border-[color:var(--nb-line)] flex-shrink-0">
          <button
            onClick={() => setDrawerOpen(false)}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[color:var(--nb-muted)] hover:text-[color:var(--nb-ink)] transition-colors"
            style={{ border: '1px solid var(--nb-line-strong)' }}
          >
            {t('Cancel')}
          </button>
          <button onClick={handleSave} className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary">
            {editing ? t('Save Changes') : t('Add Member')}
          </button>
        </div>
      </RightDrawer>

      {/* Confirm delete dialog */}
      {confirmDelete && (() => {
        const m = teamMembers.find(x => x.id === confirmDelete);
        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
            <div className="mp-card p-5 max-w-xs w-full space-y-3">
              <p className="text-sm font-bold text-[color:var(--nb-ink)]">{t('Remove {name}?', { name: m?.name })}</p>
              <p className="text-xs text-[color:var(--nb-muted)]">{t('This only removes the team member record. Historical sales data is preserved.')}</p>
              <div className="flex gap-2 pt-1">
                <button onClick={() => setConfirmDelete(null)} className="flex-1 py-2 rounded-lg text-sm text-[color:var(--nb-muted)]" style={{ border: '1px solid var(--nb-line-strong)' }}>{t('Cancel')}</button>
                <button onClick={() => handleDelete(confirmDelete)} className="flex-1 py-2 rounded-lg text-sm font-bold text-[color:var(--nb-on)] bg-[color:var(--mp-danger)]/20 hover:bg-[color:var(--mp-danger)]/30 border border-[color:var(--mp-danger)]/40 transition-colors">{t('Remove')}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function MemberRow({ member, onEdit, onDelete }: {
  member: TeamMember;
  onEdit: (m: TeamMember) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="mp-card px-3 py-2.5 flex items-center gap-3">
      {/* Avatar */}
      <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-sm font-bold"
        style={{ background: member.active ? 'color-mix(in srgb, var(--mp-accent) 20%, transparent)' : 'color-mix(in srgb, var(--nb-ink) 5%, transparent)', color: member.active ? 'var(--mp-accent)' : 'var(--nb-muted)' }}>
        {member.name.charAt(0).toUpperCase()}
      </div>
      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[color:var(--nb-ink)] truncate">{member.name}</p>
        <p className="text-xs text-[color:var(--nb-muted)] truncate">
          {[member.phone, member.email].filter(Boolean).join(' · ') || t('No contact info')}
        </p>
      </div>
      {/* Status badge */}
      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${member.active ? 'text-[color:var(--mp-ok)] bg-[color:var(--mp-ok)]/10' : 'text-[color:var(--nb-muted)] bg-white/5'}`}>
        {member.active ? t('Active') : t('Off')}
      </span>
      {/* Actions */}
      <div className="flex items-center gap-1">
        <button onClick={() => onEdit(member)} className="w-7 h-7 flex items-center justify-center rounded-lg text-[color:var(--nb-muted)] hover:text-[color:var(--mp-accent)] hover:bg-[color:color-mix(in_srgb,_var(--mp-accent)_10%,_transparent)] transition-colors">
          <Pencil size={12} />
        </button>
        <button onClick={() => onDelete(member.id)} className="w-7 h-7 flex items-center justify-center rounded-lg text-[color:var(--nb-muted)] hover:text-[color:var(--mp-danger)] hover:bg-[color:color-mix(in_srgb,_var(--mp-danger)_10%,_transparent)] transition-colors">
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}
