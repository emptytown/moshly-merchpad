/**
 * MoshlyLoad — load a project, or one of its shows, from Moshly. Projects and shows
 * belong to Moshly, so every tool loads them in this one window, with the same steps:
 * pick the project, then the whole project or one of its shows.
 * Browser only, no dependencies. Look: the kit classes (`.m-card`, `.m-btn`, `.m-input`)
 * from moshly-design-tokens, so it follows the user's skin.
 * It only reads: the tool keeps a copy of what was picked, and nothing syncs afterwards.
 * Source of truth: emptytown/moshly-modules (modules/MoshlyLoad). Copy, do not edit the copy.
 * Plain-JavaScript copy: moshlyLoad.js; keep both in sync.
 */

export interface MoshlyProject {
  id: string;
  name: string;
  type: string;
}

/** Date (YYYY-MM-DD) and time (HH:MM, "" when not known) are local to where the show is. */
export interface MoshlyShow {
  id: string;
  title: string;
  projectId: string;
  date: string;
  time: string;
  location: string;
  status: "tentative" | "confirmed";
}

export interface MoshlyLibrary<P extends MoshlyProject = MoshlyProject> {
  projects: P[];
  /** The next ones first; null when they can't be read right now. */
  shows: MoshlyShow[] | null;
}

export interface MoshlyPick<P extends MoshlyProject = MoshlyProject> {
  project: P;
  /** Null: the whole project. */
  show: MoshlyShow | null;
}

export interface MoshlyLoadOptions<P extends MoshlyProject> {
  /** Reads the user's projects and shows, through the tool's own way to moshly.io. */
  load: () => Promise<MoshlyLibrary<P>>;
  /** Default "en". */
  lang?: "en" | "pt";
  /** For what has no shows (e.g. a keyword search): picking the project ends it, `show` is always null. */
  projectOnly?: boolean;
}

const TEXTS = {
  en: {
    title: "Load from Moshly",
    help: "This tool gets a copy. What you change later in Moshly stays there.",
    loading: "Loading...",
    failed: "Your projects couldn't be loaded.",
    retry: "Try again",
    close: "Close",
    back: "All projects",
    noProjects: "No projects yet. Create one in Moshly, in your dashboard.",
    whole: "The whole project",
    wholeHelp: "Without choosing a show",
    shows: (n: number) => (n === 1 ? "1 show" : `${n} shows`),
    noShows: "No shows saved to Moshly for this project yet.",
    showsFailed: "The shows couldn't be loaded right now. You can still load the project.",
    search: "Find a show",
    confirmed: "Confirmed",
    tentative: "To confirm",
  },
  pt: {
    title: "Carregar do Moshly",
    help: "Esta tool fica com uma cópia. O que mudares depois no Moshly fica lá.",
    loading: "A carregar...",
    failed: "Não consegui ir buscar os teus projetos.",
    retry: "Tentar outra vez",
    close: "Fechar",
    back: "Todos os projetos",
    noProjects: "Ainda não há projetos. Cria um no Moshly, na tua dashboard.",
    whole: "O projeto inteiro",
    wholeHelp: "Sem escolher um show",
    shows: (n: number) => (n === 1 ? "1 show" : `${n} shows`),
    noShows: "Ainda não há shows deste projeto guardados no Moshly.",
    showsFailed: "Não consegui ir buscar os shows agora. Podes carregar o projeto na mesma.",
    search: "Procurar show",
    confirmed: "Confirmado",
    tentative: "Por confirmar",
  },
};

const SEARCH_FROM = 7;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, css: string, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.style.cssText = css;
  if (text) node.textContent = text;
  return node;
}

/** "14 Mar 2027, 21:30" */
export function moshlyShowDay(show: Pick<MoshlyShow, "date" | "time">, lang: "en" | "pt" = "en"): string {
  const day = new Date(`${show.date}T00:00:00Z`).toLocaleDateString(lang === "pt" ? "pt-PT" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
  return show.time ? `${day}, ${show.time}` : day;
}

/** Opens the window. Resolves with what the user picked, or null if they closed it. */
export function openMoshlyLoad<P extends MoshlyProject>({ load, lang = "en", projectOnly = false }: MoshlyLoadOptions<P>): Promise<MoshlyPick<P> | null> {
  const t = TEXTS[lang];
  const dialog = el("dialog", "m-card", "margin:auto;width:min(480px,calc(100vw - 32px));max-height:80dvh;overflow-y:auto;overscroll-behavior:contain");
  dialog.setAttribute("aria-labelledby", "moshly-load-title");
  const head = el("div", "", "display:flex;align-items:center;justify-content:space-between;gap:12px");
  const title = el("h2", "", "margin:0;font-size:18px;font-weight:800", t.title);
  title.id = "moshly-load-title";
  const closeButton = el("button", "m-btn m-btn--ghost", "padding:0 12px", t.close);
  closeButton.type = "button";
  head.append(title, closeButton);
  const body = el("div", "", "display:grid;gap:8px;margin-top:12px");
  body.setAttribute("aria-live", "polite");
  dialog.append(head, el("p", "", "margin:4px 0 0;font-size:14px;color:var(--nb-muted)", t.help), body);

  const note = (text: string) => el("p", "", "margin:8px 0;font-size:14px;color:var(--nb-muted)", text);

  function row(name: string, details: string[], onClick: () => void) {
    const button = el("button", "m-btn", "display:block;width:100%;height:auto;padding:10px 12px;text-align:left;white-space:normal");
    button.type = "button";
    button.append(el("span", "", "display:block;font-size:15px;font-weight:700;overflow-wrap:anywhere", name));
    const line = details.filter(Boolean).join(" · ");
    if (line) button.append(el("span", "", "display:block;margin-top:2px;font-size:14px;font-weight:500;overflow-wrap:anywhere", line));
    button.addEventListener("click", onClick);
    return button;
  }

  return new Promise((resolve) => {
    let done = false;
    const finish = (pick: MoshlyPick<P> | null) => {
      if (done) return;
      done = true;
      dialog.close();
      dialog.remove();
      resolve(pick);
    };

    function showProjects(library: MoshlyLibrary<P>) {
      if (library.projects.length === 0) return body.replaceChildren(note(t.noProjects));
      body.replaceChildren(...library.projects.map((project) => {
        const shows = library.shows?.filter((s) => s.projectId === project.id).length ?? 0;
        return row(project.name, [project.type, shows && !projectOnly ? t.shows(shows) : ""], () => projectOnly ? finish({ project, show: null }) : showProject(library, project));
      }));
    }

    function showProject(library: MoshlyLibrary<P>, project: P) {
      const shows = library.shows?.filter((s) => s.projectId === project.id);
      const top: HTMLElement[] = [];
      if (library.projects.length > 1) {
        const back = el("button", "m-btn m-btn--ghost", "justify-self:start;padding:0 8px", `← ${t.back}`);
        back.type = "button";
        back.addEventListener("click", () => showProjects(library));
        top.push(back);
      }
      top.push(el("h3", "", "margin:0;font-size:16px;font-weight:800;overflow-wrap:anywhere", project.name));
      const whole = row(t.whole, [t.wholeHelp], () => finish({ project, show: null }));
      top.push(whole);

      const list = el("div", "", "display:grid;gap:8px");
      const fill = (wanted: string) => list.replaceChildren(...(shows ?? [])
        .filter((s) => `${s.title} ${s.location}`.toLowerCase().includes(wanted))
        .map((s) => row(s.title, [moshlyShowDay(s, lang), s.location, t[s.status]], () => finish({ project, show: s }))));
      fill("");
      if (shows && shows.length >= SEARCH_FROM) {
        const search = el("input", "m-input", "");
        search.type = "search";
        search.placeholder = t.search;
        search.setAttribute("aria-label", t.search);
        search.addEventListener("input", () => fill(search.value.trim().toLowerCase()));
        top.push(search);
      }
      body.replaceChildren(...top, shows?.length ? list : note(shows ? t.noShows : t.showsFailed));
      whole.focus({ preventScroll: true });
    }

    async function start() {
      body.replaceChildren(note(t.loading));
      try {
        const library = await load();
        if (done) return;
        if (library.projects.length === 1 && !projectOnly) showProject(library, library.projects[0]);
        else showProjects(library);
      } catch (error) {
        if (done) return;
        console.warn("[moshly-load] not loaded", error);
        const retry = el("button", "m-btn", "justify-self:start", t.retry);
        retry.type = "button";
        retry.addEventListener("click", () => void start());
        body.replaceChildren(note(t.failed), retry);
      }
    }

    closeButton.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    dialog.addEventListener("keydown", (e) => e.stopPropagation()); // the page's own shortcuts
    dialog.addEventListener("click", (e) => { if (e.target === dialog && !inside(dialog, e)) finish(null); });
    document.body.append(dialog);
    dialog.showModal();
    void start();
  });
}

/** A click on the backdrop also has the dialog as its target. */
export function inside(dialog: HTMLElement, { clientX, clientY }: MouseEvent): boolean {
  const box = dialog.getBoundingClientRect();
  return clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
}
