# Task Manager

[![CI](https://github.com/MurtazaSaifee/hammoq-task-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/MurtazaSaifee/hammoq-task-manager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live app:** <https://tasks.murtazasaifee.com>

A personal Kanban board for tasks with zero sign-up friction: each browser receives an anonymous `HttpOnly` owner cookie, and tasks persist across reloads while staying isolated per browser (ADR-0002). Cards move across three columns (`To do`, `In progress`, `Done`) via mouse, touch, or keyboard drag-and-drop, and support priorities, date-only due dates, tags, checklists, recurrence, Archive, Trash, and URL-synced filtering. Anonymous demo tasks automatically expire 30 days after their last update.

![Desktop Kanban board with columns, filters, priorities, due dates, tags, and checklist progress](docs/screenshots/board-desktop.png)

## Engineering highlights

- **Single shared contract & optimistic concurrency:** Zod 4 strict schemas in `shared/` drive both React form validation and Express payload checks (blocking unknown keys and NoSQL operators), paired with `version`-checked `PATCH` and `move` operations (`409 CONFLICT` reload on stale tabs).
- **Edge-to-Lambda hardening at `~$0/month`:** CloudFront enforces strict `Content-Security-Policy` (`frame-ancestors 'none'`), `X-Frame-Options: DENY`, and HSTS on `/*` and `/api/*`, injects an SSM-backed `X-Origin-Verify` header verified with `crypto.timingSafeEqual` (`403` on raw `execute-api` hits before touching MongoDB), and pairs API Gateway throttling with per-IP `express-rate-limit` keyed on `CloudFront-Viewer-Address`.
- **Bounded free-tier storage:** Fractional-indexed column ranks update in place inside MongoDB replica-set transactions, while a 500-active-task cap per owner and a 30-day `updatedAt` TTL index keep MongoDB Atlas M0 storage bounded indefinitely at `$0/month`.
- **Three-seam verification:** Unit tests for shared pure rules (`shared/`), Supertest API integration tests against an in-memory MongoDB replica set (`server/`), full `<App />` React Testing Library + MSW tests (`client/`), and CDK template assertions (`infra/`).

<details>
<summary>More screenshots: task detail drawer and mobile layout</summary>

![Slide-over task editor drawer with notes, priority, due date, tags, and checklist](docs/screenshots/task-drawer.png)

![Responsive mobile view with single-column swipeable board and bottom navigation](docs/screenshots/board-mobile.png)

</details>

The decisions behind the design are documented in `docs/adr/`.

## Features

- A three-column board (To do, In progress, Done) with a count per column. Drag cards within a column or into another column, with a mouse, by touch (press and hold) or from the keyboard. The order persists across reloads.
- Quick add from a column, or the full New task drawer (`C`).
- Tasks have a title (up to 200 characters), notes (up to 2000), priority (low, medium, high), a due date with no time, up to 10 tags, and a checklist of up to 50 items. Each card shows checklist progress.
- Due dates read as "Today", "Tomorrow", a weekday, or "3 days overdue". Overdue dates are red and today's is amber.
- Repeat daily, weekly or monthly, every N periods. Repeating needs a due date. Completing a task creates its next occurrence at the top of To do, in the same transaction.
- Archive (reversible) and Trash (restore or delete forever), each with an Undo toast. "Archive all" clears the Done column.
- Search (titles and notes) and filters (priority, due, tags), applied instantly. Filters live in the URL, so a reload or bookmark keeps them.
- Conflict detection: a save from a stale tab is rejected with a 409, and the drawer reloads the latest version with a notice.
- Limit of 500 active tasks per owner, with a clear message when it is reached.
- Keyboard shortcuts: `/` or ⌘K to search, `C` for a new task, Esc to close, ⌘↵ to save.
- Works on a phone: full-width columns you swipe between, a bottom tab bar, and a full-screen drawer.

## Architecture

```
Browser
  │  https://tasks.murtazasaifee.com
  ▼
CloudFront (adds X-Origin-Verify; Shield Standard DDoS protection)
  ├── /*      ──► S3 (private bucket, Origin Access Control): the React build
  └── /api/*  ──► API Gateway (HTTP API)
                    └─► Lambda (Express via serverless-http)
                          └─► MongoDB Atlas (M0, replica set)

Lambda reads the Mongo URI and the origin secret from SSM Parameter Store
(SecureString) once per cold start, and rejects any request without the
origin header before it connects to the database.
```

The whole app is one CDK stack, `HammoqTaskStack`, in us-east-1. The frontend and the API share one origin, so there is no CORS. The decisions behind each part are in ADR-0001 (stack and deployment) and ADR-0006 (security and cost).

**Protection layers.** There is no WAF, which was dropped to stay within the $0 budget (ADR-0006, amendment 2026-10-29). The app and API are protected by:
- Edge security headers via a custom CloudFront `ResponseHeadersPolicy` on `/*` and `/api/*`: `Content-Security-Policy` (`'self'` + `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- Per-IP rate limiting (`express-rate-limit` keyed on `CloudFront-Viewer-Address`, port stripped): 120 requests/minute overall on `/api/*` and 30 requests/minute on `POST`/`PATCH`/`DELETE` writes, returning `429 RATE_LIMITED` in the standard error shape, backed by API Gateway stage throttling (20 req/s, burst 40).
- The origin lock: CloudFront adds `X-Origin-Verify`, so the raw API URL returns `403 FORBIDDEN` before connecting to the database.
- CloudFront's built-in Shield Standard DDoS protection.
- Strict Zod validation, unknown keys rejected, JSON-only writes, and a 16 KB body limit.
- Owner scoping and bounded storage: every query filters on the owner cookie, active tasks are capped at 500 per owner, and a MongoDB TTL index expires tasks 30 days after their last update.
- `helmet` on API responses.

## Tech stack

- **Language:** TypeScript in strict mode, end to end, in npm workspaces.
- **shared:** Zod 4 schemas (one validation source for the form and the API), fractional-indexing for ranks, and the pure rules (dates, recurrence, filters, tags). Callers never import the libraries directly.
- **client:** React 19, Vite 8, Tailwind CSS 4 (Precision tokens, ADR-0007), TanStack Query 5, dnd-kit, Geist (self-hosted, so the CSP stays `'self'`).
- **server:** Express 5, Helmet, Mongoose 9 on MongoDB. Transactions need a replica set.
- **infra:** AWS CDK in TypeScript. S3, CloudFront, API Gateway, Lambda, SSM, Route 53, ACM and an AWS Budget.
- **Tests:** Vitest, Supertest with an in-memory MongoDB replica set, React Testing Library with Mock Service Worker.

## Run locally

Requirements: Node.js and npm. Tested with Node 26.

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `npm run dev` starts the API on port 3001 and Vite on port 5173, and Vite forwards `/api` to the API.

- With no `MONGO_URI` set, the API starts an in-memory MongoDB replica set. Data is lost when you stop it. The first run downloads a MongoDB binary (mongodb-memory-server), so it needs internet access once.
- To use your own MongoDB, set `MONGO_URI` to a replica-set connection string. Transactions need a replica set.

## Test and build

From the repo root:

```sh
npm test          # every workspace (Vitest)
npm run typecheck # TypeScript, strict, every workspace
npm run build     # client bundle (client/dist) and server bundle (server/dist)
```

Three test seams:

- **API seam** (`server/test/*.api.test.ts`): Supertest against `createApp()` with a real in-memory replica set (`server/test/helpers/test-app.ts`). Covers owner isolation, validation, the cap, ranks, recurrence, conflicts, archive and trash, and the error contract.
- **App seam** (`client/src/App*.test.tsx`): renders the full `<App/>` in jsdom. Mock Service Worker serves an in-memory fake of the API (`client/src/test/msw.ts`) that follows the contract.
- **Shared rules** (`shared/src/*.test.ts`): table-driven tests for due labels, calendar arithmetic, recurrence (month-end clamping), filters, tag normalisation and ranks.

## Project layout

```
shared/    the task contract: Zod schemas, dates, recurrence, filters, tags, ranks
server/    Express API (createApp), task service, owner cookie, Lambda handler
client/    React + Vite app: board, drawer, filters, archive and trash views
infra/     AWS CDK stack (HammoqTaskStack) and its tests
scripts/   setup-aws.sh, the first-time setup wizard
docs/adr/  the architecture decision records
```

## Decisions

- [ADR-0001: MERN in TypeScript, deployed serverless on AWS](docs/adr/0001-stack-and-deployment.md)
- [ADR-0002: Personal task manager, scoped by an anonymous owner cookie](docs/adr/0002-personal-ownership-via-owner-cookie.md)
- [ADR-0003: Full task model](docs/adr/0003-task-model.md)
- [ADR-0004: Kanban board, Archive and Trash views, client-side filtering](docs/adr/0004-board-views-and-client-filtering.md)
- [ADR-0005: API error contract and optimistic concurrency](docs/adr/0005-api-contract.md)
- [ADR-0006: Security hardening within a $2/month budget](docs/adr/0006-security-and-cost.md)
- [ADR-0007: UI direction, "Precision"](docs/adr/0007-ui-direction-precision.md)


## What I chose not to implement

- **User accounts and sign-in.** This app focuses on creating and managing personal tasks without sign-up friction. Accounts would add sign-up, login, password reset and session handling. The owner cookie already isolates each list, and every query is scoped by `ownerId`, so accounts would change only where that ID comes from (ADR-0002).
- **Realtime sync (WebSockets).** A personal list has one user, so there is nobody to sync with live. On serverless it would need API Gateway WebSockets and a table to track connections. Stale edits are detected instead: a 409 and a reload (ADR-0005).
- **Offline support (service worker and an IndexedDB queue).** Offline writes need a queue, replay, and conflict resolution against the server's `version`. That is a project of its own, and it multiplies the testing surface.

## One limitation I would fix with another day

**The 500-task cap with client-side filtering.** The board loads every active task for the owner in one request, with no pagination. Search and filters then run in the browser over that set. The cap of 500 keeps the response and the render bounded. The cost is that a user who reaches 500 must archive before adding anything, and every column renders all of its cards.

The fix has three parts:

1. **Cursor pagination per column.** Each column requests its next page by cursor, ordered by rank within its status. The index `{ ownerId, deletedAt, archivedAt, status, rank }` already covers this, so the response size stops depending on the total number of tasks.
2. **Server-side filters.** Priority, due and tags move into the query. Search over title and notes also moves to the server. ADR-0004 rejected Atlas Search and `$text` because they cannot be tested in memory, so this part needs a new decision on how to search.
3. **Virtualised columns.** Only the visible cards render, so a long column stays smooth.

I would do this next because it is the limit a real user reaches in normal use. The fix stays in the view query path and the board, so it does not reopen the ownership or data-model decisions.

## Known behaviours

- **Monthly recurrence drifts after a month-end clamp.** The next due date moves forward from the completed occurrence's due date, not from the original day. A monthly task due on Jan 31 becomes Feb 28, and the occurrence after that is Mar 28, not Mar 31.
- **Undo of Archive all can stop at the cap.** Undo unarchives each task in its own request, and each unarchive checks the 500-task cap. If new tasks fill the board before Undo runs, the restore stops partway. The tasks already restored stay on the board, and the rest stay archived.
- **Tasks are tied to one browser's cookie.** A cleared cookie, a private window, or another browser or device shows an empty board. The app has no way to reach the earlier tasks from there. This is the cost of having no accounts (ADR-0002).

## Deploy

The stack is `HammoqTaskStack` in us-east-1. A private S3 bucket holds the client, CloudFront serves it, and an HTTP API runs the server on Lambda. See ADR-0001 and ADR-0006 for the cost and security choices.

### One-time setup

1. Run `scripts/setup-aws.sh`. It walks you through an IAM admin user (stop using root), logs the CLI in with the `hammoq` profile, bootstraps CDK, asks for the budget alert email (written to `.env` as `BUDGET_ALERT_EMAIL`), generates the origin secret and stores it in SSM. It also asks for the Atlas URI with hidden input. The URI goes to SSM only, never to `.env`, a template or `cdk.out`. If you skip that prompt, use the command in the first section above.
2. Atlas setup (M0 cluster, database user, `0.0.0.0/0` network access) is in the first section above.

### Deploy the stack

```sh
npm run deploy -w infra
```

This builds the client and server bundles, then runs `cdk deploy` with the `hammoq` profile (or `AWS_PROFILE`). It needs `AWS_ACCOUNT_ID`, `HOSTED_ZONE_ID`, `DOMAIN_NAME` and `BUDGET_ALERT_EMAIL` in `.env`. Each deploy uploads the client build and invalidates `/*` in the CloudFront cache.

The stack outputs `SiteUrl`, `DistributionId`, `DistributionArn` and `RawApiUrl`. Other infra scripts: `npm run synth -w infra` and `npm run typecheck -w infra`.

### Rotate the origin secret

CloudFront sends the origin secret to the API as `X-Origin-Verify`. The `OriginSecret` custom resource reads `/hammoq-task/origin-secret` from SSM only on create or update, so a plain redeploy does not pick up a new value. To rotate it:

1. Overwrite the SSM parameter with `aws ssm put-parameter --type SecureString --overwrite`, passing the value from a file, never on the command line.
2. Change a property of the `OriginSecret` custom resource so CloudFormation runs its update, then run `npm run deploy -w infra`.

### Smoke check

After a deploy, check that `SiteUrl` loads over HTTPS with `Content-Security-Policy` and `X-Frame-Options: DENY` headers, that creating a task works and sets the owner cookie, that bursting writes triggers `429 RATE_LIMITED`, and that a direct call to `RawApiUrl` returns `403 FORBIDDEN` from the origin-verify middleware.
