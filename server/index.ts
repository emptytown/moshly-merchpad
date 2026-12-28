import express from "express";
import cookieParser from "cookie-parser";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { syncRouter } from "./sync.js";
import { SESSION_COOKIE, issuedForThisApp, readSession, sessionSecret } from "./session.js";
import { getQuotaOverview, moshly, moshlyShows } from "./hub.js";
import { peekEndOf, sessionLengthMs, startPeekWiper } from "./_vendor/peek.js";
import { MoshlyShowsError, startShowCleaner } from "./_vendor/shows.js";
import { databaseIsUp, deleteMoshlyShow, findShow, wipePeekData } from "./db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MOSHLY_SSO_VERIFY_URL =
  process.env.MOSHLY_SSO_VERIFY_URL ||
  "https://moshly.io/api/auth/sso/verify";

const SSO_VERIFY_TIMEOUT_MS = 5000;

const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

async function startServer() {
  const app = express();
  const server = createServer(app);

  // Only Moshly may show MerchPad inside a frame (Browshly: moshly.io/app?app=merchpad).
  const frameAncestors = process.env.MOSHLY_FRAME_ANCESTORS || "https://moshly.io";
  app.use((_req, res, next) => {
    res.setHeader("Content-Security-Policy", `frame-ancestors 'self' ${frameAncestors}`);
    next();
  });

  // Sales made without network arrive together: 50 of them pass the default limit of 100 KB,
  // and a refused batch would never leave the phone.
  app.use("/api/sync", express.json({ limit: "5mb" }));
  app.use(express.json());
  app.use(cookieParser(sessionSecret()));

  function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
    if (!readSession(req)) { res.status(401).json({ error: "no_session" }); return; }
    next();
  }

  app.use("/api/sync", requireAuth, syncRouter);

  // Is MerchPad up, with its database? Public, no user data. Read by the check in Moshly-Site.
  app.get("/api/health", async (_req, res) => {
    const up = await databaseIsUp();
    res.status(up ? 200 : 503).json({ ok: up, database: up ? "up" : "down" });
  });

  // SSO callback: MerchPad receives token from Hub and validates it server-side
  app.post("/api/auth/moshly-verify", async (req, res) => {
    const { token } = req.body ?? {};
    if (!token) {
      res.status(400).json({ error: "missing_token" });
      return;
    }
    try {
      const hubRes = await fetch(MOSHLY_SSO_VERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(SSO_VERIFY_TIMEOUT_MS),
      });
      const data = (await hubRes.json()) as Record<string, unknown>;
      if (!hubRes.ok || !data.success) {
        res.status(401).json({ error: "invalid_token" });
        return;
      }
      if (!issuedForThisApp(data)) {
        console.warn("[sso] token issued for another app:", data.app ?? "(none)");
        res.status(403).json({ error: "wrong_app" });
        return;
      }
      const peekEndsAt = peekEndOf(data);
      const user = { ...(data.user as Record<string, unknown>), ...(peekEndsAt ? { peekEndsAt } : {}) };
      res.cookie(SESSION_COOKIE, JSON.stringify(user), {
        signed: true,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: sessionLengthMs(SESSION_MAX_AGE, peekEndsAt),
      });
      res.json({ ok: true, user });
    } catch (err) {
      console.error("SSO verify error:", err);
      res.status(500).json({ error: "server_error" });
    }
  });

  // Session rehydration: returns the user from the session cookie
  app.get("/api/auth/me", (req, res) => {
    const user = readSession(req);
    if (!user) {
      res.status(401).json({ error: "no_session" });
      return;
    }
    res.json({ user });
  });

  // This month's Moshly quotas (AI credits, PDF exports) for the signed-in user.
  // Before adding a paid feature: consumeQuota() before the work, refundQuota()
  // if it fails (see server/hub.ts).
  app.get("/api/quota", async (req, res) => {
    const user = readSession(req);
    if (!user) {
      res.status(401).json({ error: "no_session" });
      return;
    }
    const overview = await getQuotaOverview(user.id);
    if (!overview) {
      res.status(503).json({ error: "quota_unavailable" });
      return;
    }
    res.json(overview);
  });

  // The signed-in user's Moshly projects and shows, for the window every Moshly tool
  // loads from (client/src/lib/moshlyLoad.ts). Read only.
  app.get("/api/library", requireAuth, async (req, res) => {
    try {
      res.json(await moshly.library(readSession(req)!.id));
    } catch (err) {
      console.error("[library] not loaded", err);
      res.status(503).json({ error: "library_unavailable", message: moshly.messageFor(err) });
    }
  });

  // "Save show to Moshly", only when the user asks for it. moshly.io checks every field.
  app.put("/api/library/show", requireAuth, async (req, res) => {
    const userId = readSession(req)!.id;
    const { show, create } = req.body ?? {};
    if (!show || typeof show !== "object") {
      res.status(400).json({ error: "invalid_request", message: "This show could not be read. Try again." });
      return;
    }
    try {
      await moshlyShows.save(userId, show, create === true);
    } catch (err) {
      const status = err instanceof MoshlyShowsError ? err.status : 0;
      console.error("[library] show not saved", err);
      if (status === 404) res.status(404).json({ error: "not_found", message: "This show was deleted in Moshly. Add it again as a new show." });
      else if (status === 400) res.status(400).json({ error: "invalid_request", message: "Moshly did not accept this show. Check its name, date and project." });
      else res.status(503).json({ error: "unavailable", message: moshly.messageFor(err) });
      return;
    }
    res.json({ ok: true });
    // Otherwise it is linked when the phone sends it
    findShow(userId, show.id)
      .then((mine) => { if (mine) return moshlyShows.link(userId, show.id, show.id); })
      .catch((err) => console.warn("[shows] not linked", err));
  });

  // Sign out: clear session cookie
  app.post("/api/auth/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE);
    res.json({ ok: true });
  });

  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  const port = process.env.PORT || 3000;

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    startPeekWiper({
      appId: "merchpad",
      appSecret: process.env.MOSHLY_APP_SECRET ?? "",
      hubUrl: process.env.MOSHLY_HUB_URL,
      wipe: async ({ userId, dataSince }) => {
        for (const id of await wipePeekData(userId, new Date(dataSince))) void moshlyShows.link(userId, id, null);
      },
    });
    startShowCleaner({
      appId: "merchpad",
      appSecret: process.env.MOSHLY_APP_SECRET ?? "",
      hubUrl: process.env.MOSHLY_HUB_URL,
      deleteDetails: ({ userId, id }) => deleteMoshlyShow(userId, id),
    });
  });
}

startServer().catch(console.error);
