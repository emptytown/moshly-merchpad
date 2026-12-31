# MerchPad by Moshly

[![Moshly Ecosystem](https://img.shields.io/badge/Moshly-Ecosystem-purple?style=for-the-badge)](https://moshly.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![Offline-First](https://img.shields.io/badge/Offline--First-Guaranteed-green?style=for-the-badge)](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

**MerchPad** is a high-velocity, offline-first merchandise sales tool designed specifically for merch reps at live shows. Built to handle the pressure of dark, loud, and high-stakes environments, it ensures that not a single sale is lost due to poor connectivity.

---

## 🚀 Features

- 📶 **Offline-First Architecture**: All data is stored locally in IndexedDB. Transactions are queued and synced automatically when connectivity returns.
- ⚡ **High-Velocity Tally**: Optimized for fast-paced environments with a tactile, high-density tally interface.
- 📦 **Local Project Slots**: Support for up to 3 isolated local project workspaces.
- 🔗 **Moshly sign-in**: Opens from moshly.io with your Moshly account.
- 📊 **Real-time Stock Tracking**: Visual stock thresholds (Green/Yellow/Red) based on session snapshots.
- 📁 **Master Catalogue**: Manage products, variants, and categories across different shows.
- 📉 **Review & Archive**: End-of-sale summary with session duration, revenue breakdown, and top-performing items.
- 🎨 **Neon Ledger Design**: A dark, electric aesthetic optimized for readability in concert venues.

---

## 🛠 Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, Tailwind CSS 4, shadcn/ui |
| **Routing** | Wouter |
| **State Management** | React Context + useReducer |
| **Local Database** | IndexedDB via `idb` |
| **API/Server** | Express, Node.js |
| **Build Tool** | Vite, esbuild |
| **Type Safety** | TypeScript |
| **Package Manager** | pnpm |

---

## 🏁 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+ recommended)
- [pnpm](https://pnpm.io/) (v9+)

### Installation

```bash
git clone https://github.com/moshly/merchpad.git
cd merchpad
pnpm install
```

### Development

Start the Vite development server:

```bash
pnpm dev
```

### Build & Production

Build both the client and the server:

```bash
pnpm build
```

Start the production server:

```bash
pnpm start
```

---

## 🏗 Project Structure

```text
├── client/              # React frontend
│   ├── src/
│   │   ├── components/  # UI components (shadcn/ui + custom)
│   │   ├── contexts/    # React Contexts (Global state, Projects, Theme)
│   │   ├── hooks/       # Custom React hooks
│   │   ├── lib/         # Database logic (db.ts), API helpers, utils
│   │   └── pages/       # Screen definitions (Tally, Settings, etc.)
├── server/              # Express server for serving the static app
├── shared/              # Shared types and constants
└── package.json         # Project dependencies and scripts
```

---

## 🔋 Offline-First & Sync

MerchPad is designed to be fully functional without an internet connection:

1. **Local-First Writes**: Every transaction, stock adjustment, or audit entry is written to **IndexedDB** first.
2. **Sync Queue**: Operations are added to a `syncQueue` object store.
3. **Background Sync**: When the app detects an "online" state, it drains the queue in FIFO order to the Moshly API.
4. **Idempotency**: Every operation carries a UUID to prevent duplicate processing on the backend.
5. **Opens without network**: `client/public/sw.js` keeps a copy of the page and its files. If `/api/auth/me` cannot be reached, MerchPad opens as the last signed-in user; only a 401 counts as signed out.
6. **Never silent**: `SyncNotice` says when changes are only on the device (no network, signed out, server failing).
7. **One account, one store**: each Moshly account has its own IndexedDB database and localStorage keys on the device (`lib/account.ts`). A batch names its account and the server refuses it under another session.
8. **New device**: `GET /api/sync/projects` lists all the account's projects; their names are the setting `project`.
9. **Stock on several phones**: a phone sends what it moved (`stock_move`), never its counts; Postgres adds the moves up (`move_stock`, `save_product` in `supabase/migrations/`). After sending, and every 30 seconds while visible, each phone brings the products back with `GET /api/sync/products/:projectId`.
10. **Shows and Moshly**: a show has the same id here and in Moshly (`client/src/lib/showInMoshly.ts`, `server/_vendor/shows.ts`). Loading and saving are always by hand. A show deleted in Moshly leaves MerchPad (setting `deleted_shows` tells the other phones); its sales and the stock stay.
11. **Migrations** in `supabase/migrations/` are applied by hand, before the code that needs them is merged: every push to `main` deploys.

---

## 🌍 Language

English, or Portuguese for whoever chose it in Moshly (`moshly_lang` cookie, package `@emptytown/moshly-lang` in `vendor/`, from moshly-modules). MerchPad has no picker of its own.

- Write every text in English where it is used, inside `t('Move {name}', { name })` (`client/src/lib/lang.ts`), and its Portuguese in `client/src/lib/pt.ts` under the same English. `pnpm check:lang` fails when one is missing.
- Both languages are in the main bundle, so the offline copy always has them.
- The activity log is saved in English and translated when shown (`savedText`, `savedReason`), so phones in different languages can share a project. A new kind of entry needs its template in `SAVED`.
- What the user wrote is never translated.

---

## 🎨 Design Philosophy: "Neon Ledger"

The UI follows the **Neon Ledger** approach:
- **Dark Base**: Uses `#0E0F14` to minimize eye strain and save battery on OLED screens.
- **High Contrast**: Neon accents (Purple/Magenta) highlight primary actions.
- **Tactile Feedback**: Every interaction provides immediate visual feedback, critical when haptic feedback might be missed in a loud venue.
- **Information Density**: Numeric data uses `JetBrains Mono` for maximum clarity and alignment.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

*Part of the [Moshly](https://moshly.io) Ecosystem — Empowering artists and their teams.*
