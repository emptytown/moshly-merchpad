import type { MoshlyLibrary, MoshlyProject } from './moshlyLoad';

export type LibraryProject = MoshlyProject & { description: string };

/** The account's Moshly projects and shows. Needs a connection. */
export async function fetchLibrary(): Promise<MoshlyLibrary<LibraryProject>> {
  const res = await fetch('/api/library', { cache: 'no-store' });
  if (!res.ok) throw new Error(`server responded ${res.status}`);
  return (await res.json()) as MoshlyLibrary<LibraryProject>;
}
