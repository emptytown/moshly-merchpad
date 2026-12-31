/**
 * A MerchPad show and its show in Moshly have the same id. MerchPad keeps its own copy: nothing syncs by
 * itself, except that a show deleted in Moshly leaves MerchPad too (its sales and the stock stay).
 */
import { accountKey } from './account';
import { getDB, type Show } from './db';
import { fetchLibrary, putShow } from './library';
import { askShowUpdate, copyOfShow, openMoshlySave, showChanged, takeOpen, type MoshlyShowCopy } from './moshlyShow';
import { refreshProjects } from './projectSync';
import { loadLocalProjects, setActiveProjectId } from './projects';
import { mapShow, type DbShow } from './restoreFromServer';
import { lang } from './lang';

const TIMEOUT_MS = 6_000;

/** The show picked in the Office, per project. */
export const selectedShowKey = (projectId: string) => accountKey(`mp_selected_show_${projectId}`);

const place = (show: Pick<Show, 'venue' | 'city'>) => [show.venue, show.city].filter(Boolean).join(', ');

// What Moshly said about each show the last time this phone looked
const COPIES_KEY = 'mp_moshly_shows';
function copies(): Record<string, MoshlyShowCopy> {
  try { return JSON.parse(localStorage.getItem(accountKey(COPIES_KEY)) ?? '{}') as Record<string, MoshlyShowCopy>; } catch { return {}; }
}
export function keepCopy(copy: MoshlyShowCopy): void {
  try { localStorage.setItem(accountKey(COPIES_KEY), JSON.stringify({ ...copies(), [copy.id]: copyOfShow(copy) })); } catch { /* full: it only won't ask */ }
}

/** The "Save show to Moshly" window. True if it was saved. */
export async function saveToMoshly(show: Show, projectName?: string): Promise<boolean> {
  const time = copies()[show.id]?.date === show.date ? copies()[show.id].time : ''; // MerchPad has no time
  const saved = await openMoshlySave({
    lang,
    tool: 'MerchPad',
    show: { title: show.name, date: show.date, time, location: place(show) },
    showId: show.id, newId: show.id, sameId: true, projectName,
    load: fetchLibrary, save: putShow,
  });
  if (saved) keepCopy(saved);
  return !!saved;
}

/** Asks, once per change, whether to use what changed in Moshly. Returns the show to save, or null. */
export async function changedInMoshly(show: Show, stillOpen: () => boolean): Promise<Show | null> {
  const found = (await fetchLibrary()).shows?.find((s) => s.id === show.id);
  if (!found || !stillOpen()) return null;
  const before = copies()[show.id];
  const mine = { ...copyOfShow(found), title: show.name, date: show.date, location: place(show) };
  const ask = before && showChanged(before, found) && showChanged(mine, found);
  const use = ask && await askShowUpdate({ lang, tool: 'MerchPad', before, now: found });
  keepCopy(found);
  if (!use) return null;
  // A show needs a venue in MerchPad: the old one stays when Moshly has none
  const moved = found.location && found.location !== mine.location;
  return { ...show, name: found.title, date: found.date, ...(moved ? { venue: found.location, city: undefined } : {}) };
}

/**
 * Before anything loads: when Moshly asked for a show ("Tool details on MerchPad"), makes it the one picked
 * in the Office, in its project. This phone may not have it yet if it was added on another one.
 */
export async function openAskedShow(): Promise<void> {
  const id = takeOpen();
  if (!id) return;
  try {
    const db = await getDB();
    let show = await db.get('shows', id);
    if (!show) {
      const res = await fetch(`/api/sync/show/${encodeURIComponent(id)}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) return;
      show = mapShow(((await res.json()) as { show: DbShow }).show);
      // An empty project gets all its data from the server when it opens: one show in it would stop that
      const { projectId } = show;
      const kept = await Promise.all([db.countFromIndex('products', 'by-project', projectId), db.countFromIndex('shows', 'by-project', projectId)]);
      if (kept.some((n) => n > 0)) await db.put('shows', show);
    }
    const { projectId } = show;
    if (!loadLocalProjects().some((p) => p.id === projectId)) await refreshProjects();
    if (!loadLocalProjects().some((p) => p.id === projectId)) return;
    setActiveProjectId(projectId);
    localStorage.setItem(selectedShowKey(projectId), id);
  } catch (err) {
    console.warn('[MerchPad] Could not open the show asked for:', err);
  }
}
