/**
 * ThemeContext — MerchPad follows the look of the Moshly Shell.
 *
 * The Shell (moshly.io) owns the look: Neo Brut or Legacy Purple, day or night. Inside the
 * Shell it arrives as `moshly:style`; outside it (merchpad.moshly.io opened directly) it comes
 * from the shared moshly_skin / moshly_theme cookies that the Shell writes. MerchPad has no
 * picker of its own. `shell.followStyle` puts the look on <html> (data-skin, data-mode, the hub
 * classes and Tailwind's `dark`), and the Moshly tokens do the rest.
 */
import React, { createContext, useContext, useEffect, useState } from "react";
import { shell } from "../lib/shell";
import type { MoshlyStyle } from "../lib/moshlyShell";

export type Skin = MoshlyStyle["skin"];
export type Mode = MoshlyStyle["mode"];

export const SKIN_NAMES: Record<Skin, string> = { neo: "Neo Brut", legacy: "Legacy Purple" };

interface ThemeContextType {
  skin: Skin;
  mode: Mode;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [style, setStyle] = useState<MoshlyStyle>(() => {
    const now = shell.style();
    shell.applyStyle(now); // before the first paint
    return now;
  });

  useEffect(
    () =>
      shell.followStyle((next) => {
        setStyle(next);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", getComputedStyle(document.body).backgroundColor);
      }),
    [],
  );

  return <ThemeContext.Provider value={{ skin: style.skin, mode: style.mode }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
