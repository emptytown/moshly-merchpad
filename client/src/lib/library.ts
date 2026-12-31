import type { MoshlyLibrary, MoshlyProject, MoshlyShow } from './moshlyLoad';
import { t } from './lang';

export type LibraryProject = MoshlyProject & { description: string };

/** The account's Moshly projects and shows. Needs a connection. */
export async function fetchLibrary(): Promise<MoshlyLibrary<LibraryProject>> {
  const res = await fetch('/api/library', { cache: 'no-store' });
  if (!res.ok) throw new Error(`server responded ${res.status}`);
  return (await res.json()) as MoshlyLibrary<LibraryProject>;
}

/** Saves a show to Moshly. Throws with a message for the user when the server gave one. */
export async function putShow(show: MoshlyShow, create: boolean): Promise<void> {
  const res = await fetch('/api/library/show', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ show, create }),
  });
  if (res.ok) return;
  const { message } = (await res.json().catch(() => ({}))) as { message?: string };
  throw new Error(message && t(message));
}
