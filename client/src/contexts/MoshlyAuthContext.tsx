import React, { createContext, useContext, useEffect, useState } from "react";
import { openAccount, readLastUser, saveLastUser, type KnownUser } from "../lib/account";
import { loadProjectsOnNewDevice } from "../lib/projectSync";
import { openAskedShow } from "../lib/showInMoshly";

export type MoshlyUser = KnownUser;

interface MoshlyAuthContextType {
  user: MoshlyUser | null;
  loading: boolean;
  /** The server could not be reached and nobody had signed in on this device before. */
  unreachable: boolean;
  /** Opened from the device's memory, but the server has since said the session is over. */
  sessionEnded: boolean;
  logout: () => Promise<void>;
}

/** On a weak network, how long to wait for the server before opening as the last user. */
const SERVER_WAIT_MS = 2_500;
const SERVER_TIMEOUT_MS = 20_000;

type Answer = MoshlyUser | "no-session" | "unreachable";

/** Only a 401 means signed out: a network or server failure says nothing about the session. */
async function askServer(): Promise<Answer> {
  try {
    const res = await fetch("/api/auth/me", { cache: "no-store", signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
    if (res.status === 401) return "no-session";
    if (!res.ok) return "unreachable";
    const data = (await res.json()) as { user?: MoshlyUser };
    return data.user ?? "no-session";
  } catch {
    return "unreachable";
  }
}

const MoshlyAuthContext = createContext<MoshlyAuthContextType | undefined>(undefined);

export function MoshlyAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MoshlyUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);

  useEffect(() => {
    // The sign-in page is about to replace the session and reload
    if (window.location.pathname === "/auth/callback") return;

    async function start() {
      const lastUser = readLastUser();
      const asked = askServer();
      const wait = new Promise<Answer>((resolve) => setTimeout(() => resolve("unreachable"), SERVER_WAIT_MS));
      const answer = await (lastUser ? Promise.race([asked, wait]) : asked);

      if (answer === "no-session") {
        saveLastUser(null);
        return;
      }
      const opened = answer === "unreachable" ? lastUser : answer;
      if (!opened) {
        setUnreachable(true);
        return;
      }
      await openAccount(opened.id);
      if (answer !== "unreachable") {
        saveLastUser(opened);
        await loadProjectsOnNewDevice();
      }
      await openAskedShow();
      setUser(opened);
      setLoading(false);

      // The answer may still arrive after opening from memory
      const late = await asked;
      if (late === "no-session") {
        saveLastUser(null);
        setSessionEnded(true);
      } else if (late !== "unreachable") {
        saveLastUser(late);
        if (late.id !== opened.id) window.location.reload();
      }
    }

    start()
      .catch((err) => {
        console.error("[MerchPad] Could not open the account:", err);
        setUnreachable(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const logout = async () => {
    saveLastUser(null);
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <MoshlyAuthContext.Provider value={{ user, loading, unreachable, sessionEnded, logout }}>
      {children}
    </MoshlyAuthContext.Provider>
  );
}

export function useMoshlyAuth() {
  const ctx = useContext(MoshlyAuthContext);
  if (!ctx) throw new Error("useMoshlyAuth must be used inside MoshlyAuthProvider");
  return ctx;
}
