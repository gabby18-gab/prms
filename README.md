# PRMS — Phone Rental Management System

A production-oriented management console for a phone rental shop that rents out roughly
10–30 Android phones. It tracks the phone inventory, rentals and customers, blocks or
allows apps through reusable policies, groups devices, and pushes those policies to real
phones through **Google's Android Management API** (Android Enterprise) — or lets you
explore the whole workflow in a clearly-labelled **DEMO** mode that never pretends to
control real hardware.

> **Legitimate device management only.** PRMS manages company-owned rental phones through
> the official Android Enterprise APIs (Google's built-in Android Device Policy agent).
> It does not contain spyware, hidden surveillance, keylogging, screen recording, camera or
> microphone access, password collection, or message monitoring. See
> [docs/ANDROID_ENTERPRISE.md](docs/ANDROID_ENTERPRISE.md) for what the real provider does
> and requires.

---

## Contents

- [What is included](#what-is-included)
- [Screens](#screens)
- [DEMO mode vs Android Enterprise mode](#demo-mode-vs-android-enterprise-mode)
- [Quick start (local development)](#quick-start-local-development)
- [Docker Compose](#docker-compose)
- [Environment variables](#environment-variables)
- [Database and seed data](#database-and-seed-data)
- [Scripts](#scripts)
- [Testing](#testing)
- [Security model](#security-model)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Known limits and next steps](#known-limits-and-next-steps)

---

## What is included

| Area | Implemented |
| --- | --- |
| **Authentication** | Email + password login with bcrypt, opaque session tokens stored hashed in PostgreSQL, `HttpOnly` `SameSite=Strict` cookie, session expiry, logout, "sign out other sessions", sign-in rate limiting, profile and password change. |
| **Dashboard** | Live metrics from the database: device totals, availability, enrollment and sync states, demo-simulated count, overdue rentals, a "needs attention" list and recent activity. |
| **Devices** | Register, edit, archive (soft retire), search and filter; device detail with policy state, enrollment (QR for real devices, simulated enrollment in DEMO), live status refresh, sync now, policy assignment/unassignment, groups and rental history. |
| **Device Groups** | CRUD; a group can carry one default policy that cascades to all current members; adding a member to a group with a policy assigns it; optional immediate sync. |
| **App Restrictions** | Reusable application policies (strict allowlist or blocklist) over an app catalog; per-app access (`ALLOWED` / `BLOCKED`) and optional managed configuration JSON for allowed apps; assign to devices and groups; versioned policies that return to `PENDING` after edits until devices confirm. |
| **Rental Management** | Create/edit rentals, quick return, overdue highlighting, reference numbers, customer name/contact, device availability kept in sync (`AVAILABLE` / `RENTED` / `MAINTENANCE`), active rentals block retirement and double-booking. |
| **Activity Logs** | Paginated audit trail of every administrative action with filters, expandable metadata and no leaked secrets. |
| **Settings** | Administrator profile, shop information, restriction defaults, device provider configuration (DEMO / Android Enterprise, service-account key, enterprise binding, Google sign-up helper, connection verification) and security/session controls. |
| **Provider layer** | Pluggable provider abstraction with `demo.provider.js`, `androidEnterprise.provider.js` and a provider registry; credentials encrypted at rest with AES-256-GCM. |
| **Honest statuses** | A policy is only `SYNCED` when the provider confirms it. DEMO syncs are stored as `DEMO_SIMULATED` and labelled "not applied to a real phone". Unconfigured Android attempts end as `NOT_CONFIGURED`. |

## Screens

The React client uses a dark slate sidebar, a light workspace, indigo accents and a
responsive layout with a slide-over navigation drawer on small screens.

- `/login` — sign in (optional demo hint when `VITE_SHOW_DEMO_HINT=true`)
- `/` — Dashboard
- `/devices`, `/devices/:id` — Devices, device detail
- `/groups` — Device Groups
- `/policies`, `/policies/new`, `/policies/:id/edit` — App Restrictions
- `/rentals` — Rental Management
- `/activity` — Activity Logs
- `/settings` — Settings (tabs: Account, Shop & defaults, Device provider, Security)

Every data screen has loading skeletons, empty states, error states with retry, and
confirmation dialogs for destructive actions. Forms show inline field validation from the
server's `422` responses.

## DEMO mode vs Android Enterprise mode

PRMS never fakes device control. Two provider modes exist:

| | **DEMO** | **ANDROID_MANAGEMENT** |
| --- | --- | --- |
| Purpose | Explore the workflow, train staff, develop the UI | Control real, enrolled rental phones |
| What "enroll" does | Marks the local record enrolled as a **simulation** | Creates a real enrollment token / QR from Google |
| What "sync" does | Records the desired policy locally as **`DEMO_SIMULATED`** | Publishes an Android policy, assigns it to the device, and waits for the device to report it |
| Displayed as | "DEMO", "Demo simulated", "Demo only — not applied to a real phone" | `SYNCED` only after Google confirms `appliedPolicyName` + `appliedPolicyVersion`; otherwise `PENDING` / `FAILED` / `NOT_CONFIGURED` |

The active provider is the mode used for **newly registered devices**. Each device stores
its own `managementProvider` (`DEMO`, `ANDROID_MANAGEMENT`, or `UNMANAGED` for records that
predate any provider), so switching modes never rewrites history:

- A `DEMO` device stays a simulation device and can never be synced to a real phone.
- An `ANDROID_MANAGEMENT` device requires the Android provider to be configured; otherwise
  syncs honestly end in `NOT_CONFIGURED`.
- A device registered while Android Enterprise is active cannot receive a real enrollment
  or sync until the provider is configured and verified in **Settings → Device provider**.

For real phones you need three things that are **not** bundled and cannot be bypassed by
this project: a Google Cloud project with the Android Management API enabled, a service
account key, and a customer-owned Android Enterprise created through Google's sign-up flow.
Google controls eligibility, quotas and production access. Read
[docs/ANDROID_ENTERPRISE.md](docs/ANDROID_ENTERPRISE.md) before buying/registering devices.

## Quick start (local development)

### Prerequisites

- Node.js **20+** (developed and tested on Node 26) and npm
- PostgreSQL **14+** (developed on PostgreSQL 17) — local install, portable binaries, or the
  bundled Docker Compose PostgreSQL
- Optional: Docker for the containerised setup

### 1. Install dependencies

```bash
npm run install:all
# equivalent to: npm install && npm --prefix server install && npm --prefix client install
```

### 2. Create the databases

PRMS uses `prms` for normal use and `prms_test` for the backend test suite (the tests
migrate and truncate `prms_test` themselves).

```sql
CREATE DATABASE prms;
CREATE DATABASE prms_test;
```

Using the Docker Compose PostgreSQL only (no Node container):

```bash
docker compose up -d postgres
# then, if needed, docker compose exec postgres psql -U prms -d prms -c 'CREATE DATABASE prms_test;'
```

### 3. Configure environment files

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env      # optional: defaults already work for local dev
```

Edit `server/.env` and fill in at least:

- `DATABASE_URL` — e.g. `postgresql://prms:yourpassword@localhost:5432/prms?schema=public`
- `PROVIDER_ENCRYPTION_KEY` — a generated base64 32-byte key:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — the first administrator created by the seed. Change the
  password from the default `Admin@12345!` (or set your own here before seeding).

Optional: `CLIENT_ORIGIN` (comma-separated origins allowed to call the API from another
origin; defaults to `http://localhost:5173`), `SESSION_TTL_HOURS`, `COOKIE_SECURE`,
`DEVICE_PROVIDER`, `SEED_DEMO_DATA`, `ONLINE_THRESHOLD_MINUTES`, `TRUST_PROXY`, and the
optional `GOOGLE_CLOUD_PROJECT_ID` / `ANDROID_ENTERPRISE_NAME` (normally configured through
the Settings UI instead).

### 4. Run migrations and seed

```bash
npm run setup:db
# = npm --prefix server run db:deploy && npm --prefix server run db:seed
```

`db:seed` is idempotent-ish and careful: it creates the first administrator only when no
admin exists, writes default settings, and seeds the sample inventory only when
`SEED_DEMO_DATA=true` (default) **and** the database has no devices yet.

### 5. Start both apps in development

```bash
npm run dev
```

- Client: <http://localhost:5173> (Vite, proxies `/api` to the API)
- API: <http://localhost:5000>

Sign in with the seeded account (default `admin@prms.local` / `Admin@12345!`, shown as a
"Fill credentials" hint on the login page only while `VITE_SHOW_DEMO_HINT=true`).

### 6. Production-style single-origin run

```bash
npm run build      # builds client/dist
npm start          # Express serves the API and the built SPA from client/dist
# open http://localhost:5000 (add the origin to CLIENT_ORIGIN only if other origins call the API)
```

## Docker Compose

The repository ships a `docker-compose.yml` with PostgreSQL 17 and the PRMS app
(`server/Dockerfile`, a multi-stage build of the client and server).

```bash
cp .env.example .env          # root env: POSTGRES_*, plus the server variables
# edit .env — especially POSTGRES_PASSWORD, PROVIDER_ENCRYPTION_KEY, ADMIN_PASSWORD, CLIENT_ORIGIN
docker compose up -d --build
docker compose exec app node prisma/seed.js     # once: creates the admin (and demo data if enabled)
```

- Default URL: <http://localhost:5000>
- The app container runs `prisma migrate deploy` on every start.
- Seeding is deliberately **not** automatic in the container, so a production deploy never
  creates demo data or a default account by accident.
- The compose file sets `NODE_ENV=production`; the bundled client is same-origin, so no
  CORS entry is needed for it. For a public deployment, put a TLS-terminating reverse proxy
  in front, set `COOKIE_SECURE=true`, `TRUST_PROXY=1`, and `CLIENT_ORIGIN` to your HTTPS
  origin(s). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Environment variables

### `server/.env`

| Variable | Default / example | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enables secure cookies by default and stricter static caching. |
| `PORT` | `5000` | API port. |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins. Requests with an `Origin` header not in this list are rejected for state-changing calls. |
| `DATABASE_URL` | — | Required. PostgreSQL connection string. |
| `SESSION_TTL_HOURS` | `12` | Session lifetime. |
| `COOKIE_SECURE` | `false` | Set `true` to issue the session cookie with `Secure` (also forced when `NODE_ENV=production`). |
| `PROVIDER_ENCRYPTION_KEY` | — | Required. Base64 32-byte key used to encrypt provider credentials at rest. Keep it stable; rotating it requires re-saving the service-account key. |
| `DEVICE_PROVIDER` | `DEMO` | Initial provider mode when no mode has been saved in Settings (`DEMO` or `ANDROID_MANAGEMENT`). |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@prms.local` / `Admin@12345!` / `Shop Administrator` | First admin created by the seed. |
| `SEED_DEMO_DATA` | `true` | When `true`, seeding an empty database also adds clearly-labelled demo devices, policies, groups and rentals. |
| `GOOGLE_CLOUD_PROJECT_ID`, `ANDROID_ENTERPRISE_NAME`, `GOOGLE_SERVICE_ACCOUNT_JSON` | unset | Optional alternatives to the Settings UI for the Android provider. Prefer the UI; anything saved there wins for credentials. |
| `ONLINE_THRESHOLD_MINUTES` | `15` | A device counts as `ONLINE` when its last status report / policy sync is within this many minutes. |
| `TRUST_PROXY` | `0` | Set to `1` (or the number of proxy hops) behind a reverse proxy so rate limiting sees real client IPs. |

> **Cookie security:** the session cookie is marked `Secure` when `COOKIE_SECURE=true` **or**
> `NODE_ENV=production`. Browsers refuse `Secure` cookies over plain HTTP, so terminate TLS
> in front of the app (the Docker image runs with `NODE_ENV=production`). For a plain-HTTP
> LAN demo, run the Node server directly with `NODE_ENV=development`.

### `client/.env` (build-time for Vite)

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://localhost:5000` | Dev-server proxy target for `/api`. |
| `VITE_SHOW_DEMO_HINT` | `true` | Shows the seeded demo credentials + "Fill credentials" button on the login page. Set to `false` in production builds. |

No secrets belong in `client/.env` — Vite inlines `VITE_*` values into the bundle.

### Root `.env` (Docker Compose only)

`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, plus the server variables above that
are read by the `app` service (`PROVIDER_ENCRYPTION_KEY`, `ADMIN_*`, `SEED_DEMO_DATA`, …).
See `.env.example`.

## Database and seed data

- ORM: **Prisma 6** with PostgreSQL. Schema: [`server/prisma/schema.prisma`](server/prisma/schema.prisma).
- Initial migration: `server/prisma/migrations/20261227120103_init`.
- Tables: `admins`, `sessions`, `devices`, `device_groups`, `device_group_members`,
  `applications`, `app_policies`, `policy_applications`, `device_policies`, `rentals`,
  `audit_logs`, `provider_configurations`, `settings` — with primary keys, foreign keys,
  indexes, unique constraints, timestamps and enums.
- `npm run db:studio` (in `server/`) opens Prisma Studio for inspection.

Seeded demo data (only when the database has no devices and `SEED_DEMO_DATA=true`):

- Administrator `admin@prms.local` / `Admin@12345!` (from `ADMIN_*`).
- 12 demo-labelled devices `PHONE-001` … `PHONE-012` (one `UNMANAGED`, two not enrolled; the
  rest carry `DEMO_SIMULATED`, `PENDING` or `NOT_CONFIGURED` policy states so every status is
  visible in the UI).
- 3 policies: **NO GAMES** (strict allowlist), **RENTAL BASIC** (blocks games + social
  messaging) and **OPEN RENTAL (BLOCK GAMES)** (blocklist mode).
- 4 device groups, 6 rentals (including one overdue and one in maintenance) and an initial
  audit trail.
- App catalog entries for popular apps (Roblox, Minecraft, YouTube, Spotify, Chrome, Maps,
  Calculator, Photos, Gmail, Messenger, WhatsApp, …).

Every seeded device and policy is explicitly demo data; none of it touches a real phone.

## Scripts

Run from the repository root unless noted.

| Command | What it does |
| --- | --- |
| `npm run install:all` | Install root, server and client dependencies. |
| `npm run dev` | Run API (`node --watch`, port 5000) and Vite client (port 5173) together. |
| `npm run build` | Build the React client into `client/dist`. |
| `npm start` | Start the API in production mode; it serves `client/dist`. |
| `npm run db:generate` | `prisma generate`. |
| `npm run db:migrate` | `prisma migrate dev` (creates/apply migrations during development). |
| `npm run db:deploy` | `prisma migrate deploy` (apply existing migrations — use in production). |
| `npm run db:seed` | Run `server/prisma/seed.js`. |
| `npm run setup:db` | `db:deploy` + `db:seed`. |
| `npm test` | Backend test suite (`server/tests`). Needs PostgreSQL with `prms_test`. |
| `npm run test:all` | Backend tests, then client unit tests (`client/tests`). |
| `node scripts/smoke-e2e.mjs <url>` | In `server/`: end-to-end HTTP smoke test against a **running** server. Mutates data — use a disposable database clone. |
| `npm run db:studio` | Prisma Studio (in `server/`). |

## Testing

Verified in this workspace (Windows, Node 26.15.1, PostgreSQL 17):

| Suite | Result | What it covers |
| --- | --- | --- |
| `server/tests/api.test.js` + `providers.test.js` (`npm test` in `server/`) | **28 / 28 pass** | Auth, cookies, CSRF/origin checks (including same-origin SPA requests), rate limiting, device CRUD, application catalog, policy CRUD + assignment, honest sync statuses, update cascade, groups, rentals, retirement rules, audit logs, settings, provider config validation, Android provider unit behaviour. |
| `server/scripts/smoke-e2e.mjs` against a clone of the seeded database | **37 / 37 steps pass** | Full HTTP flow over a real running server: SPA + headers, auth, register → enroll → assign → sync → groups → policy versioning → rental lifecycle → retire rules → settings → provider errors → logout. |
| Headless Chrome UI walkthrough (Playwright driving real Chrome against the built SPA) | **18 / 18 scenarios pass**, 0 unexpected console/page errors, 0 unexpected HTTP errors | Login + validation, dashboard, device list/filter/register, detail + demo enrollment + assign + sync, edit modal, group creation, policy list/editor, rentals create + return, activity log expansion, settings tabs, provider JSON validation, 404, sign-out protection, mobile drawer. |
| `client/tests/format.test.js` (`npm run test` in `client/`) | **8 / 8 pass** | Pure client helpers (overdue logic, date input formatting, package validation, labels). |
| `npm run build` in `client/` | succeeds | Production bundle (≈472 kB JS / 46.7 kB CSS, gzip ≈138 kB / 8.3 kB). |

The Playwright script and screenshots were kept outside the repository (in the session temp
folder) because they depend on a locally installed Chrome. The HTTP smoke script is included
at `server/scripts/smoke-e2e.mjs`.

To run backend tests:

```bash
# server/tests default to: postgresql://postgres@127.0.0.1:5432/prms_test?schema=public
# override with TEST_DATABASE_URL if your PostgreSQL user/password differs
cd server
npm test
```

## Security model

- **Passwords:** bcrypt hashes; minimum 10 characters with upper/lower/digit when changed;
  new password must differ from the current one.
- **Sessions:** random 32-byte tokens; only a SHA-256 hash is stored in `sessions`; cookie is
  `HttpOnly`, `SameSite=Strict`, `Path=/`, expiring; logout and password change revoke
  sessions; "sign out other sessions" is available in Settings.
- **Authorization:** every `/api/*` route except `/api/health` and `/api/auth/login` requires
  a valid session. There is a single administrator role today; the schema keeps `role` for
  future staff accounts.
- **Input validation:** Zod schemas on every write and list query, returning `422` with
  per-field details; Prisma parameterised queries everywhere (no raw SQL with user input).
- **Transport / browser hardening:** Helmet with a strict Content-Security-Policy, no
  `X-Powered-By`, CORS allowlist driven by `CLIENT_ORIGIN` plus the API's own origin (so the
  bundled single-origin SPA works without listing its own URL), and an origin check that
  rejects cross-origin state-changing requests with `403`.
- **Rate limiting:** global API limiter and a stricter login limiter (per IP).
- **Secrets at rest:** the Google service-account JSON is encrypted with AES-256-GCM using
  `PROVIDER_ENCRYPTION_KEY`; API responses only ever expose non-secret metadata (credential
  email, project ID, enterprise name, verification timestamps).
- **Audit trail:** logins, device/policy/group/rental/provider changes are written to
  `audit_logs` with actor, entity, description and sanitised metadata. Audit output is
  checked in tests not to contain password hashes or session tokens.
- **Privacy:** audit metadata records identifiers and labels, not customer secrets; the
  system never collects device location, messages, keystrokes or screen content.
- **Secrets hygiene:** `.env` files, keys, logs, `node_modules`, `dist` and local database
  data are git-ignored; only `*.env.example` templates are committed. Nothing sensitive is
  shipped to the browser.

If you expose PRMS to the internet: serve over HTTPS, set `COOKIE_SECURE=true` and
`TRUST_PROXY=1`, replace the seeded admin password, set `VITE_SHOW_DEMO_HINT=false`, and
restrict access to the shop's network or an authenticated reverse proxy where possible.

## Project structure

```
prms/
├─ client/                       React 18 + Vite 6 + Tailwind 3 SPA
│  ├─ src/
│  │  ├─ components/             ui.jsx (design system), Layout, StatusBadges, DeviceFormModal
│  │  ├─ context/                AuthContext, ToastContext
│  │  ├─ lib/                    api.js (axios + error normalisation), format.js
│  │  ├─ pages/                  Login, Dashboard, Devices, DeviceDetail, Groups,
│  │  │                          Policies, PolicyEditor, Rentals, AuditLogs, Settings, NotFound
│  │  ├─ App.jsx, main.jsx, index.css
│  ├─ tests/format.test.js       pure helper unit tests
│  ├─ tailwind.config.js, vite.config.js
├─ server/                       Express 5 + Prisma 6 API (ESM JavaScript)
│  ├─ prisma/
│  │  ├─ schema.prisma
│  │  ├─ migrations/20261227120103_init/
│  │  └─ seed.js
│  ├─ scripts/smoke-e2e.mjs      HTTP end-to-end smoke test
│  ├─ src/
│  │  ├─ config/env.js
│  │  ├─ lib/                    prisma, errors, crypto, validation, audit, serializers
│  │  ├─ middleware/auth.js
│  │  ├─ routes/                 auth, devices, applications, policies, groups, rentals,
│  │  │                          auditLogs, dashboard, settings
│  │  ├─ services/               auth, device, policy, group, rental, auditLog, dashboard,
│  │  │  │                       settings, sync, providerConfig
│  │  │  └─ deviceManagement/    index.js, provider.interface.js,
│  │  │                          androidEnterprise.provider.js, demo.provider.js
│  │  ├─ validators/schemas.js
│  │  ├─ app.js, server.js
│  ├─ tests/                     api.test.js, providers.test.js
│  ├─ Dockerfile
├─ docs/                         ANDROID_ENTERPRISE.md, DEPLOYMENT.md, API.md
├─ docker-compose.yml
├─ .env.example                  root env for Docker Compose
└─ package.json                  convenience scripts
```

### Adding another device-management provider

1. Create `server/src/services/deviceManagement/<name>.provider.js` extending
   `DeviceManagementProvider` from `provider.interface.js` and implement the methods used by
   `sync.service.js` (`isConfigured`, `verifyConfiguration`, `createEnrollmentToken`,
   `refreshEnrollment`, `getDeviceStatus`, `syncPolicy`; optionally `createSignupUrl` /
   `completeSignup`).
2. Register it in `deviceManagement/index.js`.
3. Add the provider key to the Prisma enums (`ManagementProvider`, `ProviderType`), to
   `normalizeProvider` / provider config service, and to the validation enums.
4. Never return `SYNCED` unless the provider confirms the policy was applied.

## Documentation

- [docs/ANDROID_ENTERPRISE.md](docs/ANDROID_ENTERPRISE.md) — how the real provider works,
  Google eligibility/approval requirements, credentials checklist, device requirements,
  enrollment and sync flow, troubleshooting.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — production deployment, reverse proxy, backups,
  key management, upgrades, operational checklist.
- [docs/API.md](docs/API.md) — REST endpoint reference with request/response shapes and
  error codes.

## Known limits and next steps

- **Real-device path is implemented but not exercised against Google in this workspace**
  (no Android Management API credentials or enterprise were available). It has unit tests
  for its guards/mapping and the whole flow is isolated in `androidEnterprise.provider.js`;
  expect to validate it against your own enterprise once Google access is approved.
- Google sign-up completion expects you to paste the `enterpriseToken` returned on the
  callback URL (the app suggests a callback of `<origin>/settings` and reads `?enterpriseToken=`);
  there is no server-side OAuth callback endpoint.
- Single administrator role; no multi-user invite flow yet.
- Rental history is preserved on retirement; archived devices are hidden from lists by
  default and can be shown with the "Include archived" filter.
- No automated database backup job is included; use `pg_dump`/provider snapshots (see
  deployment guide).
- The client relies on manual browser verification / the external Playwright script;
  no Playwright test suite is committed.
