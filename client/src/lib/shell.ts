import { createMoshlyShell } from "./moshlyShell";

/** Browshly (moshly.io/app?app=merchpad): see moshlyShell.ts. */
export const shell = createMoshlyShell({
  app: "merchpad",
  hubUrl: import.meta.env.VITE_MOSHLY_HUB_URL as string | undefined,
});

export const inShell = shell.inShell;
export const goHome = () => shell.goHome();
const HUB_URL = (import.meta.env.VITE_MOSHLY_HUB_URL as string | undefined) ?? "https://moshly.io";
/** A fresh session through Moshly, which comes straight back to MerchPad. */
export const signInAgain = () => shell.reauth(`${HUB_URL}/app?app=merchpad`);
export const hubLinkTarget = shell.hubLinkTarget;
