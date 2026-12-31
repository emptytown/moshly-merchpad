import { useEffect } from "react";
import { rememberOpen } from "../lib/moshlyShow";
import { t } from '../lib/lang';

export default function AuthCallback() {
  useEffect(() => {
    rememberOpen();
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      window.location.replace("/");
      return;
    }
    fetch("/api/auth/moshly-verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      // On a weak network, open with the session this device already has
      signal: AbortSignal.timeout(12_000),
    })
      .then((r) => {
        if (r.ok) {
          // Hard redirect so MoshlyAuthProvider remounts and re-fetches /api/auth/me
          // with the newly-set session cookie (client-side navigate won't re-trigger the effect).
          window.location.replace("/");
        } else {
          window.location.replace("/?auth_error=1");
        }
      })
      .catch(() => {
        window.location.replace("/?auth_error=1");
      });
  }, []);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
        fontFamily: "Inter, sans-serif",
        color: "var(--nb-ink)",
        background: "var(--nb-paper)",
        fontSize: "1rem",
        letterSpacing: "0.05em",
      }}
    >
      {t('Signing in to MerchPad…')}
    </div>
  );
}
