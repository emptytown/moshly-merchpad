/**
 * MoshlyShell — talk to Browshly, the Moshly app frame (https://moshly.io/app?app=<slug>).
 *
 * Browshly shows each Moshly app in an iframe under its own bar (app icon menu, credits,
 * notifications). Inside the frame an app must never navigate itself to moshly.io (the hub
 * refuses to be framed): it asks the frame instead. Outside the frame everything works as
 * before. No dependencies, browser only.
 *
 * The Shell owns the look: it sends the skin (Neo Brut / Legacy Purple) and light/dark to the
 * app (`moshly:style`), and the app follows with `followStyle()`. Outside the frame the app
 * follows the same choice through the shared moshly_skin / moshly_theme cookies.
 *
 * Source of truth: emptytown/moshly-modules (modules/MoshlyShell). Copy, do not edit the copy.
 */

export type MoshlyShellOptions = {
  /** The app's slug in the Moshly catalog, e.g. "run". */
  app: string;
  /** moshly.io base URL; default https://moshly.io. */
  hubUrl?: string;
};

/** The look the Shell chose: skin family and light/dark. */
export type MoshlyStyle = { skin: "neo" | "legacy"; mode: "light" | "dark" };

/** @deprecated The Shell paints its own bar now; kept so older apps still compile. */
export type MoshlyTheme = {
  background: string;
  text: string;
  border?: string;
  accent?: string;
  scheme?: "light" | "dark";
};

export type MoshlyShell = {
  /** True when the app runs inside Browshly (or any frame). */
  inShell: boolean;
  /** Back to the Moshly launcher. */
  goHome(): void;
  /** Open the Browshly app menu; outside the frame, open this app in Browshly with the menu open. */
  openSwitcher(): void;
  /**
   * The app's session is missing or expired. Inside the frame Browshly issues a fresh sign-in
   * and reloads the app; outside it the browser goes to `fallbackUrl` (the app's usual redirect).
   */
  reauth(fallbackUrl: string): void;
  /** Tell Browshly the user's credits changed (after an AI call or PDF export). */
  quotaChanged(): void;
  /** The current look: the Shell's last word, else the shared cookies, else Neo Brut dark. */
  style(): MoshlyStyle;
  /**
   * Call `cb` now and whenever the look changes: inside the frame when the Shell says so,
   * outside it when the user comes back to the tab (a choice made elsewhere). Returns a stop function.
   */
  onStyle(cb: (style: MoshlyStyle) => void): () => void;
  /**
   * Put a look on `root` (default <html>): data-skin="neo|legacy", data-mode and data-theme
   * ="light|dark", the hub classes skin-brutal|skin-legacy + theme-light, and Tailwind's `dark`.
   * The Moshly tokens and kit (emptytown/moshly-design-tokens) answer to either.
   */
  applyStyle(style: MoshlyStyle, root?: HTMLElement): void;
  /** onStyle + applyStyle: the one call most apps need. `cb` runs after each change. */
  followStyle(cb?: (style: MoshlyStyle) => void, root?: HTMLElement): () => void;
  /** @deprecated The Shell ignores it: the look is the Shell's. */
  setTheme(theme: MoshlyTheme): void;
  /** @deprecated See setTheme. */
  themeFromCss(el?: Element | null): MoshlyTheme;
  /** `target` for links to moshly.io: "_top" inside the frame so they leave it. */
  hubLinkTarget: "_top" | undefined;
};

const TRANSPARENT = /^(transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i;

function paintedBackground(el: Element | null): string {
  for (let node = el; node; node = node.parentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && !TRANSPARENT.test(bg)) return bg;
  }
  return "rgb(255, 255, 255)";
}

/** "light" when the colour is bright (relative luminance > 0.5), else "dark". */
function schemeOf(color: string): "light" | "dark" {
  const m = color.match(/[\d.]+/g);
  if (!m || m.length < 3) return "dark";
  const [r, g, b] = m.slice(0, 3).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5 ? "light" : "dark";
}

function readCookie(name: string, values: readonly string[]): string | null {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (!m) return null;
    const v = decodeURIComponent(m[1]).split(".")[0];
    return values.includes(v) ? v : null;
  } catch {
    return null;
  }
}

/** The shared choice (cookies on .moshly.io, newest choice from any app or the hub). */
function sharedStyle(): MoshlyStyle {
  return {
    skin: readCookie("moshly_skin", ["neo", "legacy"]) === "legacy" ? "legacy" : "neo",
    mode: readCookie("moshly_theme", ["light", "dark"]) === "light" ? "light" : "dark",
  };
}

function cleanStyle(raw: unknown): MoshlyStyle | null {
  if (!raw || typeof raw !== "object") return null;
  const { skin, mode } = raw as Record<string, unknown>;
  if ((skin !== "neo" && skin !== "legacy") || (mode !== "light" && mode !== "dark")) return null;
  return { skin, mode };
}

export function createMoshlyShell(options: MoshlyShellOptions): MoshlyShell {
  const hubUrl = (options.hubUrl || "https://moshly.io").replace(/\/+$/, "");
  const hubOrigin = new URL(hubUrl).origin;

  let inShell = false;
  try {
    inShell = typeof window !== "undefined" && window.self !== window.top;
  } catch {
    inShell = true; // reading window.top threw: we are inside a cross-origin frame
  }

  const send = (type: string) => window.parent.postMessage({ type }, hubOrigin);

  let current: MoshlyStyle = typeof document !== "undefined" ? sharedStyle() : { skin: "neo", mode: "dark" };
  const listeners = new Set<(style: MoshlyStyle) => void>();
  const update = (next: MoshlyStyle) => {
    if (next.skin === current.skin && next.mode === current.mode) return;
    current = next;
    listeners.forEach((cb) => cb(current));
  };
  let listening = false;
  const listen = () => {
    if (listening || typeof window === "undefined") return;
    listening = true;
    if (inShell) {
      window.addEventListener("message", (event) => {
        if (event.origin !== hubOrigin || event.source !== window.parent) return;
        if (event.data?.type !== "moshly:style") return;
        const style = cleanStyle(event.data.style);
        if (style) update(style);
      });
      send("moshly:style-request"); // the Shell answers with moshly:style
    } else {
      const recheck = () => { if (document.visibilityState !== "hidden") update(sharedStyle()); };
      window.addEventListener("focus", recheck);
      document.addEventListener("visibilitychange", recheck);
    }
  };

  const applyStyle = (style: MoshlyStyle, root: HTMLElement = document.documentElement) => {
    const light = style.mode === "light";
    root.dataset.skin = style.skin;
    root.dataset.mode = style.mode;
    root.dataset.theme = style.mode;
    root.classList.toggle("skin-brutal", style.skin === "neo");
    root.classList.toggle("skin-legacy", style.skin === "legacy");
    root.classList.toggle("theme-light", light);
    root.classList.toggle("dark", !light);
    root.style.colorScheme = style.mode;
  };

  const onStyle = (cb: (style: MoshlyStyle) => void) => {
    listen();
    listeners.add(cb);
    cb(current);
    return () => { listeners.delete(cb); };
  };

  return {
    inShell,
    goHome() {
      if (inShell) send("moshly:home");
      else window.location.href = `${hubUrl}/launcher`;
    },
    openSwitcher() {
      if (inShell) send("moshly:switcher");
      else window.location.href = `${hubUrl}/app?app=${encodeURIComponent(options.app)}&switcher=1`;
    },
    reauth(fallbackUrl: string) {
      if (inShell) send("moshly:reauth");
      else window.location.href = fallbackUrl;
    },
    quotaChanged() {
      if (inShell) send("moshly:quota-changed");
    },
    style: () => current,
    onStyle,
    applyStyle,
    followStyle: (cb, root) =>
      onStyle((style) => {
        applyStyle(style, root);
        cb?.(style);
      }),
    setTheme(theme: MoshlyTheme) {
      if (inShell) window.parent.postMessage({ type: "moshly:theme", theme }, hubOrigin);
    },
    themeFromCss(el?: Element | null): MoshlyTheme {
      const target = el || document.body;
      const style = getComputedStyle(target);
      const background = paintedBackground(target);
      const border = style.borderBottomColor;
      return {
        background,
        text: style.color,
        border: border && !TRANSPARENT.test(border) && parseFloat(style.borderBottomWidth) > 0 ? border : undefined,
        scheme: schemeOf(background),
      };
    },
    hubLinkTarget: inShell ? "_top" : undefined,
  };
}
