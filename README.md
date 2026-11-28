# Agent Float

**Mobile-first, offline-capable PWA for mobile-money agents** (cash-in / cash-out outlets) and their
supervisors. Agents keep serving customers when the network drops; every transaction is
re-validated against the authoritative float, cash, tariff and limits when the phone reconnects.

## Features

* **Four transaction types** with explicit balance semantics: `CASH_IN` (cash ↑, e-float ↓),
  `CASH_OUT` (cash ↓ + fee, e-float ↑), `FLOAT_TOPUP`, `FLOAT_RETURN`.
* **Tiered tariff** per currency: customer fee by amount band + agent commission in basis points,
  identical on device (preview) and server (authoritative).
* **Risk limits per agent tier** - max per transaction, daily customer volume and a minimum
  e-float buffer. DB `CHECK` constraints guarantee balances can never go negative.
* **Provisional balances** - Home shows server-confirmed balances plus all not-yet-synced local
  transactions, so the agent always sees what is really in the drawer.
* **Day close** - denomination-by-denomination cash count, expected vs counted variance
  (`BALANCED` / `SHORT` / `OVER`); the business day is then locked server-side.
* **Device-to-agent binding** - a device may only transact for the agent codes in its sync scope;
  supervisors can suspend agents and see a network liquidity report.
* **No customer PII** - customers are identified only by opaque wallet tokens (`WLT_XXXXXX`);
  the validator rejects anything that looks like a phone number.
* Big-button numeric keypad, review-then-confirm flow, installable PWA (portrait).

> **Production note.** In a live mobile-money network, value movements are usually authorised
> online by the core platform. This project models the agent's own **float & cash ledger** and
> treats offline captures as *provisional* until accepted, which is the common pattern for
> agent-side bookkeeping, reconciliation and connectivity-poor regions.

## Domain commands

| Command | Rules |
| --- | --- |
| `txn.cashIn` / `txn.cashOut` | device bound to agent, agent ACTIVE, currency match, day not closed, tariff band exists, per-txn & daily limits, float/cash sufficiency, wallet token present |
| `float.topup` / `float.return` | same balance checks, no customer fee |
| `closure.submit` | one per agent per day, no later transactions, records variance |
| `agent.setStatus` | `SUPERVISOR` only |

## API (read)

* `GET /api/agents/:code/statement?from=YYYY-MM-DD&to=YYYY-MM-DD` - running balances & totals
* `GET /api/reports/network-liquidity` - `SUPERVISOR`; flags low float / low cash per agent

## Data model (MariaDB)

`agent_tiers`, `agents` (balances with `CHECK >= 0`), `fee_tiers`, `agent_transactions`
(balance-after snapshot, device & operator trail), `day_closures` (unique agent + date).

## Sync scope

`X-Sync-Scope` = the **agent code** (e.g. `AGT_0001`). Each phone only downloads its own agent's
profile, transactions and closures. The tariff is published to everyone.

## Tech stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript (strict) end to end |
| Web client | React 18, React Router, Vite, `vite-plugin-pwa` (Workbox) |
| Offline store | IndexedDB via Dexie (`dexie-react-hooks` live queries) |
| API | Node.js 20+, Express, Zod validation |
| Database | MariaDB 10.6+ (InnoDB, utf8mb4) via the official `mariadb` connector |
| Tests | Vitest (pure domain logic in `packages/shared`) |
| Tooling | npm workspaces, `tsx` for dev, `tsup` for server builds. **No Docker required.** |

## Offline-first sync model

```
 ┌──────────── Browser / PWA ─────────────┐          ┌──────────── API (Express) ────────────┐
 │ React UI ──reads──▶ IndexedDB (Dexie)  │          │ POST /api/sync/push                    │
 │    │                     ▲             │  push    │   for each command (in order):         │
 │    └─ command ─▶ outbox ─┼─────────────┼────────▶ │   • idempotency check (mutationId)     │
 │       (+ optimistic row) │             │          │   • Zod validation + domain rules      │
 │                          │  pull       │          │   • write rows in ONE transaction      │
 │       change log ────────┴─────────────┼◀──────── │   • append snapshots to change log     │
 └────────────────────────────────────────┘          │ GET /api/sync/pull?since=<seq>         │
                                                     └──────────────── MariaDB ───────────────┘
```

* **Commands, not row diffs.** The client queues intent (`entity.op` + payload) in an outbox. The
  server is the source of truth and re-validates every command against current state, so
  business invariants hold even when devices were offline for days.
* **Exactly-once.** Every command carries a client-generated UUID `mutationId`; replays return the
  stored result (`sync_mutations` table), so flaky networks never double-post.
* **Optimistic UI.** Screens write a provisional row flagged `_pending` in the same Dexie
  transaction as the outbox entry. The authoritative snapshot from the change log replaces it.
* **Rejections are visible.** A command that breaks a rule is marked `rejected`/`conflict` and shown
  on the **Sync** screen where the operator can retry or discard it (discard removes the
  optimistic row).
* **Partitioned pull.** Change-log rows carry an optional `scope` (see below); a device only
  pulls the partitions listed in its `X-Sync-Scope` header.
* **Resilient loop.** Sync runs on start, on `online`/`visibilitychange`, every 15 s, with
  exponential backoff (max 5 min) on failure. The service worker precaches the app shell and
  never caches `/api` traffic.

## Getting started (no Docker)

Prerequisites: **Node.js ≥ 20.11** and a local or remote **MariaDB ≥ 10.6** server.

```bash
# 1. install all workspaces
npm install

# 2. configure the API (replace every CAPITALISED placeholder)
cp apps/server/.env.example apps/server/.env

# 3. create the database (if needed) and apply migrations
npm run db:migrate

# 4. load demo reference data (placeholders only, no real data)
npm run db:seed

# 5. start API (http://localhost:4000) + web app (http://localhost:5173)
npm run dev
```

The MariaDB user configured in `.env` needs `CREATE`, `ALTER`, `INDEX`, `SELECT`, `INSERT`,
`UPDATE`, `DELETE` on the `agent_float` schema (plus `CREATE` on the server the first time, if the
migrator should create the database for you).

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API with hot reload (`tsx watch`) + Vite dev server with `/api` proxy |
| `npm run build` | Bundles the API to `apps/server/dist` and the PWA to `apps/web/dist` |
| `npm run typecheck` | `tsc --noEmit` in every workspace |
| `npm test` | Vitest unit tests for the domain rules |
| `npm run db:migrate` | Applies `apps/server/migrations/*.sql` in order (checksummed) |
| `npm run db:seed` | Inserts placeholder reference data and publishes it to the change log |

Production: `npm run build`, then `node apps/server/dist/index.js` behind your reverse proxy,
and serve `apps/web/dist` as static files (with `/api` proxied to the Node process).

## Identity & security

This repository intentionally contains **no passwords, API keys, tokens or personal data**.

* The API expects to run **behind an identity-aware gateway** (OIDC proxy, mTLS, etc.) that
  verifies the user and injects `X-Actor-Id`, `X-Actor-Roles` and `X-Sync-Scope` from trusted
  claims. The web app's *Settings* screen lets you set these values for local development only.
* Records reference people and places by opaque codes (e.g. `OPERATOR_001`, `CUSTOMER_REF`).
  Any field that could hold personal data in a real deployment is represented by a
  CAPITALISED placeholder such as `ORG_NAME`, `CONTACT_PHONE` or `SITE_ADDRESS`.
* All configuration lives in `apps/server/.env` (git-ignored); `.env.example` only holds
  placeholders.
* Helmet security headers, strict CORS allow-list, 1 MB JSON body limit, parameterised SQL
  everywhere, and an append-only command log (`sync_mutations`) that doubles as an audit trail.

## Repository layout

```
.
├── apps/
│   ├── server/                 # Express API
│   │   ├── migrations/         # Versioned MariaDB DDL (001_sync_core.sql, 002_*.sql…)
│   │   └── src/
│   │       ├── db/             # pool, migrator, seed
│   │       ├── domain/         # command handlers (business rules, transactions)
│   │       ├── http/           # request context, error mapping
│   │       ├── routes/         # read-only/report endpoints
│   │       └── sync/           # push/pull engine + command registry
│   └── web/                    # React PWA
│       └── src/
│           ├── db/             # Dexie schema (local mirror + outbox)
│           ├── sync/           # sync manager, session headers
│           ├── pages/          # screens
│           └── components/
├── packages/
│   └── shared/                 # Zod schemas + pure domain logic used by both sides (unit-tested)
├── .github/workflows/ci.yml    # typecheck, test, build
└── LICENSE                     # MIT
```

## License

[MIT](./LICENSE) © 2026 benikalonga. Free to use, copy, modify, merge, publish, distribute, sublicense and sell, for any purpose, provided the copyright and licence notice are kept.
