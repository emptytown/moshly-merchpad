/**
 * The account's list of projects, kept on the server so that a new phone gets all of them.
 * Each project's name and colour are the setting `project` of that project.
 */

import { accountKey } from './account';
import { enqueueSync } from './db';
import {
  hasLocalProjects, loadLocalProjects, saveLocalProjects, setActiveProjectId, PROJECT_COLORS, type MerchPadProject,
} from './projects';
import { t } from './lang';

const DELETED_KEY = 'mp_deleted_projects';
const TIMEOUT_MS = 6_000;

interface ProjectInfo {
  name: string; description?: string; color: string; createdAt: string; updatedAt?: string; deleted?: boolean;
}
interface ServerProject { id: string; info: ProjectInfo | null }

/** Saves a project's name, or that it was deleted, for the account's other devices. */
export async function publishProject(project: MerchPadProject, deleted = false): Promise<void> {
  if (deleted) rememberDeleted(project.id);
  const { name, description, color, createdAt, updatedAt } = project;
  const info: ProjectInfo = { name, description, color, createdAt, updatedAt, ...(deleted ? { deleted } : {}) };
  await enqueueSync(project.id, 'settings_update', { key: 'project', value: info });
}

function deletedHere(): string[] {
  try { return JSON.parse(localStorage.getItem(accountKey(DELETED_KEY)) ?? '[]') as string[]; } catch { return []; }
}
/** The server may still list the project until the deletion reaches it. */
function rememberDeleted(id: string): void {
  localStorage.setItem(accountKey(DELETED_KEY), JSON.stringify([...deletedHere().filter((d) => d !== id), id]));
}

async function fetchServerProjects(): Promise<ServerProject[] | null> {
  try {
    const res = await fetch('/api/sync/projects', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    return ((await res.json()) as { projects: ServerProject[] }).projects;
  } catch {
    return null;
  }
}

/** Local projects plus the ones only the server knows; the newest name wins. */
function merge(local: MerchPadProject[], server: ServerProject[]): MerchPadProject[] {
  const gone = deletedHere();
  const merged = local.map((project) => {
    const info = server.find((s) => s.id === project.id)?.info;
    if (!info || info.deleted) return project;
    const newer = project.unnamed || (info.updatedAt ?? '') > (project.updatedAt ?? '');
    return newer ? { ...project, ...info, unnamed: undefined } : project;
  });
  for (const { id, info } of server) {
    if (info?.deleted || gone.includes(id) || merged.some((p) => p.id === id)) continue;
    const placeholder = {
      name: id === 'default' ? 'My Merch' : t('Project {n}', { n: merged.length + 1 }),
      color: PROJECT_COLORS[merged.length % PROJECT_COLORS.length],
      createdAt: new Date().toISOString(),
      unnamed: true,
    };
    merged.push({ ...(info ?? placeholder), id, source: 'local' });
  }
  return merged;
}

/** A phone that has no projects yet starts with the account's, instead of an empty one. */
export async function loadProjectsOnNewDevice(): Promise<void> {
  if (hasLocalProjects()) return;
  const server = await fetchServerProjects();
  if (!server) return;
  const projects = merge([], server.sort((a, b) => Number(b.id === 'default') - Number(a.id === 'default')));
  if (projects.length === 0) return;
  saveLocalProjects(projects);
  setActiveProjectId(projects[0].id);
}

/**
 * Brings what other devices added, and sends the names the server does not have yet.
 * Returns the new list, or null if the server did not answer.
 */
export async function refreshProjects(): Promise<MerchPadProject[] | null> {
  const server = await fetchServerProjects();
  if (!server) return null;
  const projects = merge(loadLocalProjects(), server);
  saveLocalProjects(projects);
  for (const project of projects) {
    const known = server.find((s) => s.id === project.id);
    if (known && !known.info && !project.unnamed) await publishProject(project);
  }
  return projects;
}
