/**
 * ProjectsSettings — project picker and manager
 * Design: "Neon Ledger" — 3 local slots + a project loaded from Moshly
 * Accessible from Settings tab
 */

import { useState } from 'react';
import { Plus, Pencil, Trash2, Check, X, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useProjects } from '../contexts/ProjectContext';
import { MerchPadProject, PROJECT_COLORS, MAX_LOCAL_PROJECTS } from '../lib/projects';
import { cn, tint } from '../lib/utils';
import { fetchLibrary } from '../lib/library';
import { openMoshlyLoad } from '../lib/moshlyLoad';

// ── Project Editor ─────────────────────────────────────────────────────────

interface ProjectEditorProps {
  project?: MerchPadProject;
  /** What a new project starts with. */
  start?: { name: string; description: string };
  onSave: (name: string, description: string, color: string) => void;
  onClose: () => void;
}

function ProjectEditor({ project, start, onSave, onClose }: ProjectEditorProps) {
  const [name, setName] = useState(project?.name ?? start?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? start?.description ?? '');
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'color-mix(in srgb, var(--nb-paper) 90%, transparent)', backdropFilter: 'blur(8px)' }}>
      <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl animate-slide-up"
        style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between p-4 border-b"
          style={{ borderColor: 'var(--border)' }}>
          <h2 className="text-base font-bold" style={{ color: 'var(--card-foreground)' }}>
            {project ? 'Edit Project' : 'New Project'}
          </h2>
          <button onClick={onClose} className="p-1" style={{ color: 'var(--muted-foreground)' }}>
            <X size={16} />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
              style={{ color: 'var(--muted-foreground)' }}>Project Name</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Summer Tour 2026"
              className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none"
              style={{ background: 'var(--input)', color: 'var(--foreground)', borderColor: 'var(--border)' }} />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
              style={{ color: 'var(--muted-foreground)' }}>Description (optional)</label>
            <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Main tour merch stand"
              className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none"
              style={{ background: 'var(--input)', color: 'var(--foreground)', borderColor: 'var(--border)' }} />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-2"
              style={{ color: 'var(--muted-foreground)' }}>Accent Colour</label>
            <div className="flex gap-2">
              {PROJECT_COLORS.map(c => (
                <button key={c} onClick={() => setColor(c)}
                  className="w-8 h-8 rounded-full flex items-center justify-center transition-transform hover:scale-110"
                  style={{ background: c, border: color === c ? '2px solid white' : '2px solid transparent' }}>
                  {color === c && <Check size={12} className="text-white" />}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex gap-2 p-4 border-t" style={{ borderColor: 'var(--border)' }}>
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
            style={{ border: '1px solid var(--border)', color: 'var(--muted-foreground)' }}>
            Cancel
          </button>
          <button onClick={() => { if (!name.trim()) { toast.error('Name required'); return; } onSave(name.trim(), description.trim(), color); }}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[color:var(--nb-on)] mp-btn-primary">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Project Slot Card ──────────────────────────────────────────────────────

interface SlotCardProps {
  project?: MerchPadProject;
  isActive: boolean;
  slotIndex: number;
  onActivate: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCreate: () => void;
}

function SlotCard({ project, isActive, slotIndex, onActivate, onEdit, onDelete, onCreate }: SlotCardProps) {
  if (!project) {
    return (
      <button onClick={onCreate}
        className="w-full flex items-center gap-3 p-4 rounded-xl border-2 border-dashed transition-all group"
        style={{ borderColor: 'var(--border)' }}>
        <div className="mp-slot-add-icon w-10 h-10 rounded-xl flex items-center justify-center"
          style={{ background: 'var(--input)' }}>
          <Plus size={18} style={{ color: 'var(--muted-foreground)' }} />
        </div>
        <div className="text-left">
          <p className="text-sm font-semibold" style={{ color: 'var(--muted-foreground)' }}>
            Slot {slotIndex + 1} — Empty
          </p>
          <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>Tap to create a new project</p>
        </div>
      </button>
    );
  }

  return (
    <div className={cn('rounded-xl p-4 transition-all', isActive ? 'ring-2' : '')}
      style={{
        background: isActive ? `${tint(project.color, 7)}` : 'var(--input)',
        border: `1px solid ${isActive ? project.color + '50' : 'var(--border)'}`,
        ...(isActive ? { ringColor: project.color } : {}),
      }}>
      <div className="flex items-center gap-3">
        {/* Color dot / active indicator */}
        <div className="relative flex-shrink-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: `${tint(project.color, 13)}` }}>
            <Layers size={18} style={{ color: project.color }} />
          </div>
          {isActive && (
            <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center"
              style={{ background: project.color }}>
              <Check size={9} className="text-white" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-bold truncate" style={{ color: 'var(--card-foreground)' }}>
              {project.name}
            </p>
            {isActive && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0"
                style={{ background: `${tint(project.color, 13)}`, color: project.color }}>
                ACTIVE
              </span>
            )}
          </div>
          {project.description && (
            <p className="text-xs truncate" style={{ color: 'var(--muted-foreground)' }}>
              {project.description}
            </p>
          )}
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
            Slot {slotIndex + 1} · Local
          </p>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {!isActive && (
            <button onClick={onActivate}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors"
              style={{ background: `${tint(project.color, 8)}`, color: project.color, border: `1px solid ${tint(project.color, 19)}` }}>
              Switch
            </button>
          )}
          <button onClick={onEdit}
            className="p-1.5 rounded-lg transition-colors"
            style={{ color: 'var(--muted-foreground)', border: '1px solid var(--border)' }}>
            <Pencil size={12} />
          </button>
          <button onClick={onDelete}
            className="p-1.5 rounded-lg hover:text-[color:var(--mp-danger)] transition-colors"
            style={{ color: 'var(--muted-foreground)', border: '1px solid var(--border)' }}>
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Hub Project Card ───────────────────────────────────────────────────────

function HubProjectCard({ onLoad, full }: { onLoad: () => void; full: boolean }) {
  return (
    <div className="rounded-xl p-4 space-y-3"
      style={{ background: 'var(--input)', border: '1px solid var(--border)' }}>
      <p className="text-sm" style={{ color: 'var(--muted-foreground)' }}>
        {full
          ? `You have ${MAX_LOCAL_PROJECTS} projects here. Delete one to load another.`
          : 'Start a MerchPad project with the name of one you have in Moshly. Its products and stock stay here.'}
      </p>
      <button type="button" onClick={onLoad} disabled={full} className="m-btn w-full">Load from Moshly</button>
    </div>
  );
}

// ── Main Screen ────────────────────────────────────────────────────────────

export default function ProjectsSettings() {
  const { localProjects, activeProject, setActiveProject, createLocalProject, updateLocalProject, deleteLocalProject, canCreateMore } = useProjects();

  const [editingProject, setEditingProject] = useState<MerchPadProject | null>(null);
  const [creatingAtSlot, setCreatingAtSlot] = useState<number | null>(null);
  /** Name and description of the Moshly project that starts the new one. */
  const [loaded, setLoaded] = useState<{ name: string; description: string } | undefined>();

  async function loadFromMoshly() {
    const pick = await openMoshlyLoad({ load: fetchLibrary, projectOnly: true });
    if (!pick) return;
    const same = localProjects.find((p) => p.name.trim().toLowerCase() === pick.project.name.trim().toLowerCase());
    if (same) { toast.info(`"${same.name}" is already in MerchPad`); return; }
    setLoaded(pick.project);
    setCreatingAtSlot(localProjects.length);
  }

  // At least 3 slots (empty slots = undefined); other devices may have added more
  const slots: (MerchPadProject | undefined)[] = Array.from({ length: Math.max(MAX_LOCAL_PROJECTS, localProjects.length) }, (_, i) => localProjects[i]);

  function handleCreate(name: string, description: string, color: string) {
    const project = createLocalProject(name, description, color);
    if (!project) { toast.error('Maximum 3 local projects reached'); return; }
    setActiveProject(project);
    setCreatingAtSlot(null);
    toast.success(`Project "${name}" created and activated`);
  }

  function handleUpdate(name: string, description: string, color: string) {
    if (!editingProject) return;
    updateLocalProject({ ...editingProject, name, description, color });
    setEditingProject(null);
    toast.success('Project updated');
  }

  function handleDelete(project: MerchPadProject) {
    if (localProjects.filter(p => p.source === 'local').length <= 1) {
      toast.error('Cannot delete the last project');
      return;
    }
    if (!confirm(`Delete "${project.name}"? All data in this project will be lost.`)) return;
    deleteLocalProject(project.id);
    toast.success('Project deleted');
  }

  function handleSwitch(project: MerchPadProject) {
    setActiveProject(project);
    toast.success(`Switched to "${project.name}"`, { description: 'Reload the app to apply the project context.' });
  }

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="px-4 pt-4 pb-4">
        <p className="text-xs font-semibold text-[color:var(--mp-accent)] uppercase tracking-widest mb-1">Projects</p>
        <h1 className="m-title">
          Project Picker
        </h1>
        <p className="text-sm text-[color:var(--nb-muted)] mt-1">
          Each project is a fully isolated workspace — its own products, shows, sessions, and stock.
        </p>
      </div>

      <div className="px-4 space-y-3 pb-8">
        {/* Local slots */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-[color:var(--nb-muted)] uppercase tracking-wider">
              Local Slots ({localProjects.length}/{MAX_LOCAL_PROJECTS})
            </p>
          </div>
          <div className="space-y-2">
            {slots.map((project, i) => (
              <SlotCard
                key={project?.id ?? `empty-${i}`}
                project={project}
                isActive={project?.id === activeProject?.id}
                slotIndex={i}
                onActivate={() => project && handleSwitch(project)}
                onEdit={() => project && setEditingProject(project)}
                onDelete={() => project && handleDelete(project)}
                onCreate={() => { setLoaded(undefined); setCreatingAtSlot(i); }}
              />
            ))}
          </div>
        </div>

        {/* Divider */}
        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 h-px bg-[color:var(--nb-line)]" />
          <span className="text-xs text-[color:var(--nb-muted)] uppercase tracking-wider">Moshly</span>
          <div className="flex-1 h-px bg-[color:var(--nb-line)]" />
        </div>

        {/* Hub projects */}
        <HubProjectCard onLoad={() => void loadFromMoshly()} full={!canCreateMore} />

        {/* Info note */}
        <div className="rounded-xl px-3 py-2.5"
          style={{ background: 'color-mix(in srgb, var(--nb-paper) 60%, transparent)', border: '1px solid var(--nb-line)' }}>
          <p className="text-xs text-[color:var(--nb-muted)] leading-relaxed">
            <span className="text-[color:var(--nb-muted)] font-semibold">Note:</span> Switching projects takes effect on the next app reload.
            The active project is shown in the top bar throughout the app.
          </p>
        </div>
      </div>

      {/* Modals */}
      {creatingAtSlot !== null && (
        <ProjectEditor
          start={loaded}
          onSave={handleCreate}
          onClose={() => setCreatingAtSlot(null)}
        />
      )}
      {editingProject && (
        <ProjectEditor
          project={editingProject}
          onSave={handleUpdate}
          onClose={() => setEditingProject(null)}
        />
      )}
    </div>
  );
}
