/**
 * ThemeContext — MerchPad is a style slave of the Moshly Shell.
 *
 * The user picks the look in Moshly (launcher / Account): Neo Brut or Legacy Purple, day or
 * night. Moshly writes it to the shared moshly_skin / moshly_theme cookies on .moshly.io, and
 * MerchPad follows them — inside the Shell's frame and outside it. MerchPad has no picker of
 * its own and never writes the cookies. The look goes on <html> (data-skin, data-mode, the hub
 * classes and Tailwind's `dark`); the Moshly tokens (styles/moshly.css) do the rest.
 */
import React, { createContext, useContext, useEffect, useState } from "react";
import { shell } from "../lib/shell";
import { onReturn, sharedFamily, sharedMode } from "../lib/moshlySkins";

export type Skin = "neo" | "legacy";
export type Mode = "light" | "dark";
type Look = { skin: Skin; mode: Mode };

export const SKIN_NAMES: Record<Skin, string> = { neo: "Neo Brut", legacy: "Legacy Purple" };

/** Moshly's current choice; new users get Neo Brut, dark. */
function shellLook(): Look {
  return { skin: sharedFamily()?.value ?? "neo", mode: sharedMode()?.value ?? "dark" };
}

function applyLook({ skin, mode }: Look) {
  const root = document.documentElement;
  const light = mode === "light";
  root.dataset.skin = skin;
  root.dataset.mode = mode;
  root.dataset.theme = mode;
  root.classList.toggle("skin-brutal", skin === "neo");
  root.classList.toggle("skin-legacy", skin === "legacy");
  root.classList.toggle("theme-light", light);
  root.classList.toggle("dark", !light);
  root.style.colorScheme = mode;
}

interface ThemeContextType {
  skin: Skin;
  mode: Mode;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [look, setLook] = useState<Look>(() => {
    const now = shellLook();
    applyLook(now); // before the first paint
    return now;
  });

  // A choice made in Moshly while MerchPad was open shows up when the user comes back.
  useEffect(() => onReturn(() => {
    const next = shellLook();
    setLook((cur) => (cur.skin === next.skin && cur.mode === next.mode ? cur : next));
  }), []);

  useEffect(() => {
    applyLook(look);
    // Keep the Shell's bar and the phone's status bar in MerchPad's colours, as before.
    const frame = requestAnimationFrame(() => {
      const bar = document.querySelector(".mp-topbar") ?? document.body;
      shell.setTheme(shell.themeFromCss(bar));
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
    });
    return () => cancelAnimationFrame(frame);
  }, [look]);

  return <ThemeContext.Provider value={{ skin: look.skin, mode: look.mode }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
