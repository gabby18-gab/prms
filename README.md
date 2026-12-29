# PRMS — Phone Rental Management System

A production-oriented management console for a phone rental shop that rents out roughly
10–30 Android phones. It tracks phone inventory, rentals and customers, blocks or allows
apps through reusable policies, groups devices, and enforces those policies on **real,
company-owned phones through Google's Android Management API (Android Enterprise)**.

PRMS does not run a simulation. Every new device is registered for Android Enterprise, and
the app reports only what Google actually confirms: a policy is **Applied** only after the
phone reports the published policy version, and until Google is connected, enrollment and
syncs honestly report **Not configured**. (An optional, clearly-labelled training
simulation exists only when the server operator explicitly sets `ENABLE_DEMO_MODE=true`; it
is off by default and is not part of normal operation.)

> **Legitimate device management only.** PRMS manages company-owned rental phones through
> the official Android Enterprise APIs (Google's built-in Android Device Policy agent).
> It does not contain spyware, hidden surveillance, keylogging, screen recording, camera or
> microphone access, password collection, or message monitoring. See
> [docs/ANDROID_ENTERPRISE.md](docs/ANDROID_ENTERPRISE.md) for what the real provider does
> and requires, including Google's eligibility rules.

---

## Contents

- [What is included](#what-is-included)
- [Screens](#screens)
- [How real device management works](#how-real-device-management-works)
- [What you need from Google](#what-you-need-from-google)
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
| **Dashboard** | Live metrics from the database: device totals, availability, enrollment and connection states, policy sync health (applied / pending / failed / not configured), overdue rentals, a "needs attention" list and recent activity. |
| **Devices** | Register, edit, archive (soft retire), search and filter; device detail with policy state, Android Enterprise enrollment QR, live status refresh, sync now, policy assignment/unassignment, groups and rental history. |
| **Device Groups** | CRUD; a group can carry one default policy that cascades to all current members; adding a member to a group with a policy assigns it; optional immediate publish. |
| **App Restrictions** | Reusable application policies (strict allowlist or blocklist) over an app catalog; per-app access (`ALLOWED` / `BLOCKED`) and optional managed configuration JSON for allowed apps; assign to devices and groups; versioned policies that return to `Pending sync` after edits until the phone confirms. |
| **Rental Management** | Create/edit rentals, quick return, overdue highlighting, reference numbers, customer name/contact, device availability kept in sync (`AVAILABLE` / `RENTED` / `MAINTENANCE`), active rentals block retirement and double-booking. |
| **Activity Logs** | Paginated audit trail of every administrative action with filters, expandable metadata and no leaked secrets. |
| **Settings** | Administrator profile, shop information, restriction defaults, Android Enterprise connection (service-account key encrypted at rest, Google sign-up helper, connection verification) and security/session controls. |
| **Provider layer** | Provider abstraction under `server/src/services/deviceManagement/` (`provider.interface.js`, `androidEnterprise.provider.js`, plus the dormant opt-in `demo.provider.js`). Credentials are encrypted at rest with AES-256-GCM. |
| **Honest statuses** | `SYNCED` only when the Android Management API confirms `appliedPolicyName` + `appliedPolicyVersion`; otherwise `PENDING`, `FAILED` or `NOT_CONFIGURED`. Enrollment is `ENROLLED` only after the phone appears in Google's device list. |

## Screens

The React client uses a dark slate sidebar, a light workspace, indigo accents and a
responsive layout with a slide-over navigation drawer on small screens.

- `/login` — sign in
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

## How real device management works

| Step | What PRMS does | What Google / the phone does |
| --- | --- | --- |
| Register device | Creates a real inventory record with `managementProvider = ANDROID_MANAGEMENT`, `NOT_ENROLLED`. | — |
| Create enrollment QR | Calls `enterprise/enrollmentTokens` with `duration: 86400s` for work profile (24 hours, retries allowed until expiry) or `3600s` for fully managed, `additionalData: device.id`, `oneTimeOnly: false` for work profile or `true` for fully managed, and an `allowPersonalUsage` chosen by the requested mode: **work profile** (default; no factory reset) sends `PERSONAL_USAGE_ALLOWED`, **fully managed** sends `PERSONAL_USAGE_DISALLOWED`. Before creating the token it makes sure Google's `enterprises/{id}/policies/default` exists (a fresh enterprise has no policies, and a token without a resolvable policy makes the phone fail enrollment); the token names that policy when no device policy is published yet. Stores the QR payload, manual code + expiry and the chosen `enrollmentMode`; device becomes `PENDING`. | Returns a one-time QR payload, manual token value and expiry valid for 1 hour. |
| Enroll phone | **Check enrollment** (or refresh) matches the remote device by stored device name, token `additionalData`, token name or serial and stores its real state/timestamps. | Work profile (default): the QR encodes the enrollment link, so the phone's normal camera opens Google Play / Android Device Policy on an already-set-up phone; the link or manual code work too. No factory reset. Fully managed: factory-reset phone scans the raw provisioning QR in the setup wizard. |
| Assign / sync policy | Publishes the policy (`PATCH policies/{id}`) — `applications[].installType` (`BLOCKED` / `AVAILABLE`), `playStoreMode` (`WHITELIST` / `BLACKLIST`), `advancedSecurityOverrides.untrustedAppsPolicy` (`DISALLOW_INSTALL` / `ALLOW_INSTALL_DEVICE_WIDE`), optional `managedConfiguration` — then assigns it to the device (`PATCH device policyName`). | Returns the new policy `version`; the device fetches and applies the policy. |
| Confirm | Reads the device back. Marks the policy `SYNCED` only when `appliedPolicyName` matches and `appliedPolicyVersion` ≥ the published version in `ACTIVE`/`PROVISIONING`; otherwise `PENDING`. | Device reports `lastPolicySyncTime` / `lastStatusReportTime` when it checks in. |
| Live status | **Refresh status** reads the device; `ONLINE` only when enrolled, active, and seen within `ONLINE_THRESHOLD_MINUTES` (default 15). A `PENDING` policy whose published version the phone has now applied is promoted to `SYNCED`. | Reports its status and applied policy version. |

Policy statuses shown in the UI:

- **Applied** (`SYNCED`) — confirmed by Google for the current policy version.
- **Pending sync** (`PENDING`) — published and assigned to the device, waiting for the phone
  to fetch and confirm it.
- **Sync failed** (`FAILED`) — Google returned an error; the message is stored and shown.
- **Not configured** (`NOT_CONFIGURED`) — not enrolled yet, never published to Google, no
  policy assigned, or the server is not connected to Google.

Editing a policy bumps its `version` and returns devices that had already been published to
`PENDING` (keeping the last confirmed `appliedVersion`). Devices that never reached Google
stay `NOT_CONFIGURED`. A later status refresh cannot incorrectly confirm an unpublished
edit.

`AVAILABLE` means the renter *may* install the app from managed Google Play; it does not
silently force-install apps.

## What you need from Google

Real-device control is **not** automatic and cannot be bypassed by this project. You need:

1. A **Google Cloud project** with the **Android Management API** enabled.
2. A **service-account JSON key** for that project, granted permission to call the Android
   Management API (for example the *Android Management User* role).
3. A **customer-managed Android Enterprise** created through Google's sign-up flow from
   **Settings → Device provider → Start Google sign-up** (a Google account not already bound
   to an enterprise).
4. Google-certified Android phones. By default PRMS enrolls a **work profile** from the
   Android Device Policy app on an already-set-up phone (no factory reset; the phone needs
   Google Play services and a Google account). **Fully managed** enrollment is still available
   per device when a factory reset is acceptable.
5. Google's **eligibility and quota approval** for your use case. Read Google's current
   **Permissible Usage** policy and quotas before relying on production access: the Android
   Management API is aimed at commercial EMM/Device Trust/OEM solutions and organisations
   managing their own fleets, and Google disallows some uses (including monitoring-only
   solutions and solutions used exclusively for first-party in-house apps) and can suspend
   access. A single rental shop should confirm its use case with Google.

Without items 1–3, PRMS stays fully functional for inventory, rentals, customers and policy
authoring, but devices stay **Not enrolled** and syncs report **Not configured** — nothing
is faked. See [docs/ANDROID_ENTERPRISE.md](docs/ANDROID_ENTERPRISE.md) for the full setup
and troubleshooting guide.

### Optional legacy simulation (off by default)

For staff training on a throwaway database only, the server operator can set
`ENABLE_DEMO_MODE=true` and `SEED_DEMO_DATA=true`. That re-enables a `DEMO` provider whose
enrollment and syncs are stored as `DEMO_SIMULATED` (displayed as "Demo simulated", never
Applied). It never contacts a phone. Leave both unset in any real deployment — the rest of
this README assumes the default real mode.

## Quick start (local development)

### Prerequisites

- Node.js **20+** (developed and tested on Node 26) and npm
- PostgreSQL **14+** (developed on PostgreSQL 17) — local install, portable binaries, or the
  bundled Docker Compose PostgreSQL
- Optional: Docker for the containerised setup
- For real phone control: the Google Cloud project, service-account key and enterprise
  described above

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
# then, if needed: docker compose exec postgres psql -U prms -d prms -c 'CREATE DATABASE prms_test;'
```

### 3. Configure environment files

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env      # optional: the default proxy target already works
```

Edit `server/.env` and fill in at least:

- `DATABASE_URL` — e.g. `postgresql://prms:yourpassword@localhost:5432/prms?schema=public`
- `PROVIDER_ENCRYPTION_KEY` — a generated base64 32-byte key:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — the first administrator created by the seed. Set your
  own password before seeding (the example file uses a placeholder).

Leave `DEVICE_PROVIDER=ANDROID_MANAGEMENT`, `ENABLE_DEMO_MODE=false`, `SEED_DEMO_DATA=false`.
Optional: `CLIENT_ORIGIN` (comma-separated origins allowed to call the API from another
origin; defaults to `http://localhost:5173`), `SESSION_TTL_HOURS`, `COOKIE_SECURE`,
`ONLINE_THRESHOLD_MINUTES`, `TRUST_PROXY`, and the optional `GOOGLE_CLOUD_PROJECT_ID` /
`ANDROID_ENTERPRISE_NAME` (normally configured through the Settings UI instead).

### 4. Run migrations and seed

```bash
npm run setup:db
# = npm --prefix server run db:deploy && npm --prefix server run db:seed
```

`db:seed` creates the first administrator only when no admin exists, writes default
settings (provider = Android Enterprise), and seeds the starter app catalog and three policy
templates when no policies exist. It creates **no devices, groups or rentals**.

### 5. Start both apps in development

```bash
npm run dev
```

- Client: <http://localhost:5173> (Vite, proxies `/api` to the API)
- API: <http://localhost:5000>

Sign in with the administrator from `ADMIN_*`.

### 6. Production-style single-origin run

```bash
npm run build      # builds client/dist
npm start          # Express serves the API and the built SPA from client/dist
# open http://localhost:5000 (add the origin to CLIENT_ORIGIN only if other origins call the API)
```

### 7. Connect Android Enterprise

1. Open **Settings → Device provider**.
2. Paste the full service-account JSON key and click **Save & verify** (the key is encrypted
   at rest and never sent back to the browser).
3. Click **Start Google sign-up**, finish the wizard with the shop's Google account, then
   paste the `enterpriseToken` (or the whole redirect URL) into **Complete binding**. The
   page auto-fills the token when Google redirects to `/settings?enterpriseToken=…`.
4. Click **Verify connection** — the badge turns **Configured**.
5. Register a phone and open it. Leave the method on **Work profile - no factory reset**
   (default), click **Create enrollment QR**, then scan the QR with the already-set-up
   phone's camera and open the link - Google Play installs/opens **Android Device Policy**
   and guides the work-profile setup. The enrollment link and manual code on the page work
   too. Click **Check enrollment**, then assign a policy and **Sync now**. Choose **Fully managed - factory reset** instead only when you
   want whole-device control and can reset the phone.

## Docker Compose

The repository ships a `docker-compose.yml` with PostgreSQL 17 and the PRMS app
(`server/Dockerfile`, a multi-stage build of the client and server).

```bash
cp .env.example .env          # root env: POSTGRES_*, plus the server variables
# edit .env — especially POSTGRES_PASSWORD, PROVIDER_ENCRYPTION_KEY, ADMIN_PASSWORD, CLIENT_ORIGIN
docker compose up -d --build
docker compose exec app node prisma/seed.js     # once: creates the admin, apps and starter policies
```

- Default URL: <http://localhost:5000>
- The app container runs `prisma migrate deploy` on every start.
- Seeding is deliberately **not** automatic in the container, so a production deploy never
  creates a default account by accident, and the default seed creates no devices or rentals.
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
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins. Requests whose `Origin` is neither listed nor the same host as the API are rejected. |
| `DATABASE_URL` | — | Required. PostgreSQL connection string. |
| `SESSION_TTL_HOURS` | `12` | Session lifetime. |
| `COOKIE_SECURE` | `false` | Set `true` to issue the session cookie with `Secure` (also forced when `NODE_ENV=production`). |
| `PROVIDER_ENCRYPTION_KEY` | — | Required. Base64 32-byte key used to encrypt provider credentials at rest. Keep it stable; rotating it requires re-saving the service-account key. |
| `DEVICE_PROVIDER` | `ANDROID_MANAGEMENT` | Provider for newly registered devices. Only `ANDROID_MANAGEMENT` is honoured unless demo mode is explicitly enabled. |
| `ENABLE_DEMO_MODE` | `false` | Optional legacy training simulation. Leave `false`; `true` re-enables the clearly-labelled `DEMO` provider on a throwaway database. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@prms.local` / — / `Shop Administrator` | First admin created by the seed. Set a strong password. |
| `SEED_DEMO_DATA` | `false` | Only together with `ENABLE_DEMO_MODE=true` seeds simulated devices, groups and rentals. Ignored otherwise. The app catalog and starter policies are always seeded when absent. |
| `GOOGLE_CLOUD_PROJECT_ID`, `ANDROID_ENTERPRISE_NAME`, `GOOGLE_SERVICE_ACCOUNT_JSON` | unset | Optional alternatives to the Settings UI for the Android provider. Prefer the UI; anything saved there wins for credentials. |
| `ONLINE_THRESHOLD_MINUTES` | `15` | A device counts as `ONLINE` when its last status report / policy sync is within this many minutes. |
| `TRUST_PROXY` | `0` | Set to `1` (or the number of proxy hops) behind a reverse proxy so rate limiting sees real client IPs and the sign-up callback suggestion uses the forwarded protocol. |

> **Cookie security:** the session cookie is marked `Secure` when `COOKIE_SECURE=true` **or**
> `NODE_ENV=production`. Browsers refuse `Secure` cookies over plain HTTP, so terminate TLS
> in front of the app (the Docker image runs with `NODE_ENV=production`). For plain-HTTP
> local use, run the Node server directly with `NODE_ENV=development`.

### `client/.env` (build-time for Vite)

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://localhost:5000` | Dev-server proxy target for `/api`. |

No secrets belong in `client/.env` — Vite inlines `VITE_*` values into the bundle. The
client has no demo login hint or demo credentials.

### Root `.env` (Docker Compose only)

`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, plus the server variables above that
are read by the `app` service (`PROVIDER_ENCRYPTION_KEY`, `ADMIN_*`, etc.).
See `.env.example`.

## Database and seed data

- ORM: **Prisma 6** with PostgreSQL. Schema: [`server/prisma/schema.prisma`](server/prisma/schema.prisma).
- Initial migration: `server/prisma/migrations/20261227120103_init`.
- Tables: `admins`, `sessions`, `devices`, `device_groups`, `device_group_members`,
  `applications`, `app_policies`, `policy_applications`, `device_policies`, `rentals`,
  `audit_logs`, `provider_configurations`, `settings` — with primary keys, foreign keys,
  indexes, unique constraints, timestamps and enums.
- `npm run db:studio` (in `server/`) opens Prisma Studio for inspection.

What `npm run db:seed` creates by default (real mode):

- Administrator from `ADMIN_*` (only if no admin exists).
- Default settings: `device_provider = ANDROID_MANAGEMENT`, shop info, restriction defaults.
- 11 catalog apps (Roblox, Minecraft, YouTube, Spotify, Chrome, Maps, Calculator, Photos,
  Gmail, Messenger, WhatsApp) and 3 editable starter policies: **NO GAMES** (strict
  allowlist), **RENTAL BASIC** (strict allowlist, blocks games + social messaging) and
  **OPEN RENTAL (BLOCK GAMES)** (blocklist mode).
- **No devices, no groups, no rentals, no audit history, no demo records.**

To start over locally, truncate the tables (or drop/recreate the database), run
`npm run db:deploy`, then `npm run db:seed`.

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
| `node scripts/smoke-e2e.mjs <url>` | In `server/`: HTTP smoke test against a **running** server in real mode. Mutates data — use a disposable database. |
| `npm run db:studio` | Prisma Studio (in `server/`). |

## Testing

Verified in this workspace (Windows, Node 26, PostgreSQL 17, `ENABLE_DEMO_MODE` unset):

| Suite | Result | What it covers |
| --- | --- | --- |
| `npm test` in `server/` (`api.test.js`, `providers.test.js`, `real-flow.test.js`) | **36 / 36 pass** | Auth, cookies, origin checks, rate limiting, device CRUD, catalog, policy CRUD/assignment, honest `NOT_CONFIGURED` states when Google is absent, update cascade, groups, rentals, retirement, audit logs, settings, provider validation, Android provider unit behaviour - **plus a full real-mode flow against a local mock of Google's Android Management API**: service-account save, sign-up URL, enterprise binding, verification, work-profile enrollment token/QR (`PERSONAL_USAGE_ALLOWED`, no factory reset), manual code + enrollment link, one-time token secrets hidden after expiry, opt-in fully managed enrollment (`PERSONAL_USAGE_DISALLOWED`), phone matching, policy publish (`WHITELIST`/`BLACKLIST`, blocked/allowed apps, managed config), `PENDING` → `SYNCED` confirmation via sync and via status refresh, policy version bumps, Google errors → `FAILED` with last confirmed version kept, recovery, and no simulated rows. |
| `node scripts/smoke-e2e.mjs` against a disposable seeded database | **36 / 36 steps pass** | HTTP flow over a real running server in real mode: SPA + headers, auth, register → assign → honest `NOT_CONFIGURED` sync → enrollment 503 → groups → policy versioning → rental lifecycle → retire rules → settings → provider errors and `DEMO_MODE_DISABLED` → logout. |
| Headless Chrome UI walkthrough (Playwright driving real Chrome against the built SPA) | **10 / 10 real-mode checks pass**, 0 page errors, only expected 401 pre-login and 503 unconfigured-enrollment responses | Login has no demo hint; fresh dashboard (0 devices, setup-required notice, no demo stat); empty devices page without DEMO filter; register device → Android Enterprise toast; device detail → honest "not configured" enrollment error; assign policy → `Not configured`, never Applied; starter policies listed; Settings → Device provider offers only Android Enterprise with Google setup steps; no demo wording. |
| `npm run test` in `client/` | **8 / 8 pass** | Pure client helpers (overdue logic, date input formatting, package validation, labels). |
| `npm run build` in `client/` | succeeds | Production bundle (≈466 kB JS / 46 kB CSS, gzip ≈137 kB / 8.2 kB). |

The Playwright scripts and screenshots live outside the repository (in the session temp
folder) because they depend on a locally installed Chrome. The HTTP smoke script is included
at `server/scripts/smoke-e2e.mjs`.

To run backend tests:

```bash
# server/tests default to: postgresql://postgres@127.0.0.1:5432/prms_test?schema=public
# override with TEST_DATABASE_URL if your PostgreSQL user/password differs
cd server
npm test
```

**Real Google-side verification:** PRMS has been tested end-to-end against a faithful local
mock of the Android Management API (request shapes, `updateMask`s, enum values, version
confirmation). It has **not** been run against a live Google enterprise from the build
environment because no Google Cloud project, service-account key or enterprise was available
there. Once you have those, follow section 7 above; expect to validate it against your own
enterprise and report any Google-side discrepancy.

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
`TRUST_PROXY=1`, replace the seeded admin password, and restrict access to the shop's
network or an authenticated reverse proxy where possible.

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
│  │  └─ seed.js                 admin + settings + starter catalog; demo inventory only if opted in
│  ├─ scripts/smoke-e2e.mjs      HTTP end-to-end smoke test (real mode)
│  ├─ src/
│  │  ├─ config/env.js
│  │  ├─ lib/                    prisma, errors, crypto, validation, audit, serializers
│  │  ├─ middleware/auth.js
│  │  ├─ routes/                 auth, devices, applications, policies, groups, rentals,
│  │  │                          auditLogs, dashboard, settings
│  │  ├─ services/               auth, device, policy, group, rental, auditLog, dashboard,
│  │  │  │                       settings, sync, providerConfig
│  │  │  └─ deviceManagement/    index.js, provider.interface.js,
│  │  │                          androidEnterprise.provider.js, demo.provider.js (opt-in only)
│  │  ├─ validators/schemas.js
│  │  ├─ app.js, server.js
│  ├─ tests/                     api.test.js, providers.test.js, real-flow.test.js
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
  Google eligibility / Permissible Usage / approval requirements and quotas, credentials
  checklist, device requirements, enrollment and sync flow, troubleshooting.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — production deployment, reverse proxy, backups,
  key management, upgrades, operational checklist.
- [docs/API.md](docs/API.md) — REST endpoint reference with request/response shapes and
  error codes.

## Known limits and next steps

- **Live Google verification is pending your credentials.** The flow is exercised
  end-to-end against a mock Android Management API; the first run against your real Google
  Cloud project / enterprise should confirm Google's exact responses (and your eligibility
  under its Permissible Usage policy).
- Google sign-up completion expects you to paste the `enterpriseToken` returned on the
  callback URL (the app suggests a callback of `<origin>/settings` and reads
  `?enterpriseToken=`); there is no server-side OAuth callback endpoint.
- Enrollment matching covers provider device name, token `additionalData`, token name and
  serial number; if a device is enrolled outside PRMS with none of those markers, register
  it and enroll it from PRMS instead.
- Single administrator role; no multi-user invite flow yet.
- Policies cover app allow/block lists, Play Store mode, untrusted-app installs and managed
  configuration. Kiosk mode, device password rules, remote wipe/lock, camera/mic toggles and
  location are intentionally out of scope.
- Rental history is preserved on retirement; archived devices are hidden from lists by
  default and can be shown with the "Include archived" filter.
- No automated database backup job is included; use `pg_dump`/provider snapshots (see the
  deployment guide).
- The client relies on browser verification / the external Playwright script; no Playwright
  test suite is committed.
