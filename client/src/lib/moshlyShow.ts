/**
 * What a tool does with one show kept in Moshly, the same in every tool: save it to Moshly,
 * ask whether to use what changed there since, and open what Moshly asked for (`?open=`).
 * Browser only; needs moshlyLoad.ts beside it. Look: the kit classes from moshly-design-tokens.
 * Nothing syncs by itself: every change, in either direction, is the user's choice.
 * Source of truth: emptytown/moshly-modules (modules/MoshlyLoad). Copy, do not edit the copy.
 */
import { el, inside, moshlyShowDay, type MoshlyLibrary, type MoshlyShow } from "./moshlyLoad";

/** What Moshly said about a show the last time the tool looked. Kept with the tool's own show. */
export type MoshlyShowCopy = Pick<MoshlyShow, "id" | "title" | "date" | "time" | "location">;

export const copyOfShow = ({ id, title, date, time, location }: MoshlyShowCopy): MoshlyShowCopy => ({ id, title, date, time, location });

/** Moshly keeps one spelling per venue, so capitals alone are not a change. */
const samePlace = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The show changed in Moshly since `copy` was taken. */
export const showChanged = (copy: MoshlyShowCopy, now: MoshlyShowCopy): boolean =>
  copy.title !== now.title || copy.date !== now.date || copy.time !== now.time || !samePlace(copy.location, now.location);

const TEXTS = {
  en: {
    changed: "This show changed in Moshly",
    changedHelp: (tool: string) => `Do you want these changes in ${tool} too? The rest of your work stays as it is.`,
    fields: { title: "Name", day: "Date", location: "Venue" },
    empty: "Empty",
    notNow: "Not now",
    update: (tool: string) => `Update in ${tool}`,
    save: "Save show to Moshly",
    saveHelp: (tool: string) => `Your other tools will be able to load it. What you added in ${tool} stays in ${tool}.`,
    loading: "Loading...",
    failed: "Your projects couldn't be loaded.",
    retry: "Try again",
    noProjects: "You need a project. Create it first in Moshly, under Account.",
    mode: "What to do",
    updateSaved: "Update the saved one",
    createNew: "Create a new one",
    project: "Project",
    choose: "Choose the project",
    status: "Status",
    tentative: "To confirm",
    confirmed: "Confirmed",
    cancel: "Cancel",
    saveAction: "Save",
    updateAction: "Update",
    saving: "Saving...",
    notSaved: "The show couldn't be saved. Try again.",
  },
  pt: {
    changed: "Este show mudou no Moshly",
    changedHelp: (tool: string) => `Queres estas mudanças também no ${tool}? O resto do teu trabalho fica como está.`,
    fields: { title: "Nome", day: "Data", location: "Local" },
    empty: "Vazio",
    notNow: "Agora não",
    update: (tool: string) => `Atualizar no ${tool}`,
    save: "Guardar show no Moshly",
    saveHelp: (tool: string) => `As outras tools passam a poder carregá-lo. O que juntaste no ${tool} fica no ${tool}.`,
    loading: "A carregar...",
    failed: "Não consegui ir buscar os teus projetos.",
    retry: "Tentar outra vez",
    noProjects: "Precisas de um projeto. Cria-o primeiro no Moshly, em Account.",
    mode: "O que fazer",
    updateSaved: "Atualizar o que existe",
    createNew: "Criar um novo",
    project: "Projeto",
    choose: "Escolhe o projeto",
    status: "Estado",
    tentative: "Por confirmar",
    confirmed: "Confirmado",
    cancel: "Cancelar",
    saveAction: "Guardar",
    updateAction: "Atualizar",
    saving: "A guardar...",
    notSaved: "Não consegui guardar o show. Tenta outra vez.",
  },
};

const MUTED = "margin:0;font-size:14px;color:var(--nb-muted)";

/** A window with a title, a line of help and two buttons at the bottom: 30% to leave, 70% to act. */
function openSheet(titleText: string, help: string, leaveText: string, actText: string, onLeave: () => void) {
  const dialog = el("dialog", "m-card", "margin:auto;width:min(480px,calc(100vw - 32px));max-height:85dvh;overflow-y:auto;overscroll-behavior:contain");
  const title = el("h2", "", "margin:0;font-size:18px;font-weight:800;outline:none", titleText);
  title.tabIndex = -1;
  title.id = `moshly-show-${Math.random().toString(36).slice(2)}`;
  dialog.setAttribute("aria-labelledby", title.id);
  const body = el("div", "", "display:grid;gap:12px;margin:14px 0");
  const leave = el("button", "m-btn m-btn--ghost", "flex:3;min-width:0;padding:0 8px", leaveText);
  const act = el("button", "m-btn m-btn--primary", "flex:7;min-width:0;padding:0 8px", actText);
  leave.type = act.type = "button";
  const foot = el("div", "", "display:flex;gap:8px");
  foot.append(leave, act);
  dialog.append(title, el("p", "", `${MUTED};margin-top:4px`, help), body, foot);
  leave.addEventListener("click", onLeave);
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); onLeave(); });
  dialog.addEventListener("keydown", (e) => e.stopPropagation()); // the page's own shortcuts
  dialog.addEventListener("click", (e) => { if (e.target === dialog && !inside(dialog, e)) onLeave(); });
  document.body.append(dialog);
  dialog.showModal();
  title.focus(); // neither answer looks chosen already
  return { body, act, close: () => { dialog.close(); dialog.remove(); } };
}

/** Two choices side by side, one of them on. */
function choice<T extends string>(label: string, options: [T, string][], first: T, onPick: (value: T) => void): HTMLElement {
  const group = el("div", "m-seg", "display:grid;grid-template-columns:1fr 1fr;width:100%");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  const buttons = options.map(([value, text]) => {
    const button = el("button", "", "min-height:44px;padding:4px 8px;white-space:normal", text);
    button.type = "button";
    button.addEventListener("click", () => { paint(value); onPick(value); });
    return { value, button };
  });
  const paint = (on: T) => buttons.forEach(({ value, button }) => {
    button.setAttribute("aria-pressed", String(value === on));
  });
  paint(first);
  group.append(...buttons.map(({ button }) => button));
  return group;
}

/**
 * "This show changed in Moshly": what it said, what it says now, and whether to use it in this tool.
 * Ask only when showChanged(), and keep the new copy whatever the answer, so it asks once per change.
 */
export function askShowUpdate({ tool, before, now, lang = "en" }: { tool: string; before: MoshlyShowCopy; now: MoshlyShowCopy; lang?: "en" | "pt" }): Promise<boolean> {
  const t = TEXTS[lang];
  return new Promise((resolve) => {
    let done = false;
    const finish = (yes: boolean) => {
      if (done) return;
      done = true;
      sheet.close();
      resolve(yes);
    };
    const sheet = openSheet(t.changed, t.changedHelp(tool), t.notNow, t.update(tool), () => finish(false));
    sheet.act.addEventListener("click", () => finish(true));
    const rows: [string, string, string][] = [
      [t.fields.title, before.title, now.title],
      [t.fields.day, moshlyShowDay(before, lang), moshlyShowDay(now, lang)],
      [t.fields.location, before.location, now.location],
    ];
    for (const [label, old, fresh] of rows) {
      if (label === t.fields.location ? samePlace(old, fresh) : old === fresh) continue;
      const row = el("div", "", "font-size:15px;overflow-wrap:anywhere");
      row.append(
        el("div", "", "font-size:13px;color:var(--nb-muted)", label),
        el("s", "", "display:block;color:var(--nb-muted)", old || t.empty),
        el("strong", "", "display:block", fresh || t.empty),
      );
      sheet.body.append(row);
    }
  });
}

export interface MoshlySaveOptions {
  /** The tool's name, as people read it. */
  tool: string;
  /** What will be saved. The tool makes sure it has a title and a date first. */
  show: Pick<MoshlyShow, "title" | "date" | "time" | "location">;
  /** The Moshly show this one is tied to, if any: the user chooses between updating it and a new one. */
  showId?: string;
  /** The tool's show and the one in Moshly share their id, so there is no "create a new one". */
  sameId?: boolean;
  /** The id a new one gets, for a tool that has its own. */
  newId?: string;
  /** Chosen from the start when it exists. */
  projectId?: string;
  projectName?: string;
  /** The same as for openMoshlyLoad. */
  load: () => Promise<MoshlyLibrary>;
  /** Sends it to Moshly. An Error's message is shown to the user. */
  save: (show: MoshlyShow, create: boolean) => Promise<void>;
  lang?: "en" | "pt";
}

/** "Save show to Moshly". Resolves with the show as saved, or null if the user left. */
export function openMoshlySave({ tool, show, showId, newId = crypto.randomUUID(), sameId = false, projectId = "", projectName = "", load, save, lang = "en" }: MoshlySaveOptions): Promise<MoshlyShow | null> {
  const t = TEXTS[lang];
  return new Promise((resolve) => {
    let done = false;
    let saving = false;
    const finish = (saved: MoshlyShow | null) => {
      if (done || (saving && !saved)) return;
      done = true;
      sheet.close();
      resolve(saved);
    };
    const sheet = openSheet(t.save, t.saveHelp(tool), t.cancel, t.saveAction, () => finish(null));
    const { act, body } = sheet;
    act.disabled = true;

    const card = el("div", "", "padding:10px 12px;border:1px solid var(--nb-line);border-radius:8px;overflow-wrap:anywhere");
    card.append(
      el("strong", "", "display:block;font-size:15px", show.title),
      el("span", "", "font-size:14px;color:var(--nb-muted)", [moshlyShowDay(show, lang), show.location].filter(Boolean).join(" · ")),
    );
    const form = el("div", "", "display:grid;gap:12px");
    form.setAttribute("aria-live", "polite");
    const problem = el("p", "", "margin:0;font-size:14px;font-weight:700");
    problem.setAttribute("role", "alert");
    body.append(card, form, problem);

    async function start() {
      form.replaceChildren(el("p", "", MUTED, t.loading));
      let library: MoshlyLibrary;
      try {
        library = await load();
      } catch (error) {
        console.warn("[moshly-show] projects not loaded", error);
        const retry = el("button", "m-btn", "justify-self:start", t.retry);
        retry.type = "button";
        retry.addEventListener("click", () => void start());
        form.replaceChildren(el("p", "", MUTED, t.failed), retry);
        return;
      }
      if (library.projects.length === 0) return form.replaceChildren(el("p", "", MUTED, t.noProjects));

      const saved = showId ? library.shows?.find((s) => s.id === showId) : undefined;
      const freshId = newId === saved?.id ? crypto.randomUUID() : newId; // the same if the request is repeated
      let update = !!saved;
      let status: MoshlyShow["status"] = saved?.status ?? "tentative";

      const label = el("label", "", "display:grid;gap:6px;font-size:14px;font-weight:700", t.project);
      const select = el("select", "m-input", "width:100%;min-height:44px;font-size:16px");
      const none = el("option", "", "", t.choose);
      none.value = "";
      select.append(none, ...library.projects.map((project) => {
        const option = el("option", "", "", project.name);
        option.value = project.id;
        return option;
      }));
      const byName = library.projects.find((p) => p.name.trim().toLowerCase() === projectName.trim().toLowerCase());
      const first = [saved?.projectId, projectId, byName?.id, library.projects.length === 1 ? library.projects[0].id : ""]
        .find((id) => id && library.projects.some((p) => p.id === id));
      select.value = first ?? "";
      label.append(select);

      const refresh = () => {
        act.disabled = !select.value;
        act.textContent = update ? t.updateAction : t.saveAction;
      };
      select.addEventListener("change", refresh);

      const parts: HTMLElement[] = [];
      if (saved && !sameId) {
        parts.push(choice(t.mode, [["update", t.updateSaved], ["create", t.createNew]], "update", (mode) => { update = mode === "update"; refresh(); }));
      }
      parts.push(label, choice(t.status, [["tentative", t.tentative], ["confirmed", t.confirmed]], status, (value) => { status = value; }));
      form.replaceChildren(...parts);
      refresh();

      act.addEventListener("click", async () => {
        if (saving) return;
        const next: MoshlyShow = { ...show, id: update ? saved!.id : freshId, projectId: select.value, status };
        saving = true;
        act.disabled = true;
        act.textContent = t.saving;
        problem.textContent = "";
        try {
          await save(next, !update);
          finish(next);
        } catch (error) {
          console.warn("[moshly-show] not saved", error);
          problem.textContent = (error instanceof Error && error.message) || t.notSaved;
          saving = false;
          refresh();
        }
      });
    }
    void start();
  });
}

// ── What Moshly asked to open ───────────────────────────────────────────────

const OPEN_KEY = "moshly_open";

/** On the page that takes `?token=`: keeps `?open=` until the tool is ready, also through a new sign-in. */
export function rememberOpen(search = window.location.search): void {
  const ref = new URLSearchParams(search).get("open");
  if (!ref || !/^[\w-]{1,64}$/.test(ref)) return;
  try { sessionStorage.setItem(OPEN_KEY, ref); } catch { /* storage blocked: it opens where the user left off */ }
}

/** Moshly asked for something to open and it hasn't been taken yet. */
export function isOpenAsked(): boolean {
  try { return sessionStorage.getItem(OPEN_KEY) !== null; } catch { return false; }
}

/** The tool's own id of what to open, once; null when there is nothing to open. */
export function takeOpen(): string | null {
  try {
    const ref = sessionStorage.getItem(OPEN_KEY);
    sessionStorage.removeItem(OPEN_KEY);
    return ref;
  } catch {
    return null;
  }
}
