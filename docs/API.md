# REST API reference

Base path: `/api`. All endpoints except `GET /api/health` and `POST /api/auth/login`
require a valid session cookie (`prms_session`). The bundled React client uses these same
endpoints; there is no private API.

- **Content type:** `application/json` for requests with a body.
- **Auth:** `Cookie: prms_session=<token>` (set by login). `HttpOnly`, `SameSite=Strict`,
  `Secure` when `COOKIE_SECURE=true` or `NODE_ENV=production`.
- **IDs:** UUID strings.
- **Dates:** ISO 8601 strings in responses; date inputs (`startDate`, `expectedReturnDate`,
  `actualReturnDate`) accept `YYYY-MM-DD` or an ISO timestamp.
- **CSRF / CORS:** browser requests are trusted when their `Origin` is listed in
  `CLIENT_ORIGIN` **or** matches the host that served the request (same-origin, which is how
  the bundled SPA calls the API). Other origins are rejected (`403 ORIGIN_NOT_ALLOWED` on
  state-changing methods, `403 CORS_NOT_ALLOWED` from the CORS layer). Non-browser clients
  without an `Origin` header are allowed.

## Errors

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Validation failed.", "details": { "name": ["Device name is required."] } } }
```

| HTTP | Typical `code` | When |
| --- | --- | --- |
| 400 | `INVALID_JSON`, `INVALID_IDENTIFIER`, `INVALID_REQUEST` | Malformed JSON or identifier. |
| 401 | `AUTH_REQUIRED`, `INVALID_CREDENTIALS` | Missing/expired/invalid session (`AUTH_REQUIRED`); wrong login (`INVALID_CREDENTIALS`). |
| 403 | `ORIGIN_NOT_ALLOWED`, `CORS_NOT_ALLOWED` | Disallowed origin. |
| 404 | `NOT_FOUND`, `API_NOT_FOUND` | Missing record or route. |
| 409 | `CONFLICT`, `DEVICE_ARCHIVED`, `RELATION_CONFLICT`, `SIGNUP_NOT_STARTED` | Duplicate/unique conflict, archived-device operation, assigned policy delete, active rental blocks retirement, sign-up completion without a pending sign-up. |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 1 MB. |
| 422 | `VALIDATION_ERROR` | Zod validation; `details` maps field → messages. |
| 429 | `RATE_LIMITED` | Global API or login rate limit exceeded. |
| 500 | `INTERNAL_ERROR`, `PROVIDER_CREDENTIALS_UNREADABLE` | Unexpected server error (no stack/SQL leaked). |
| 502 | `PROVIDER_API_ERROR` | Google rejected a call or could not be reached. |
| 503 | `PROVIDER_NOT_CONFIGURED` | Android provider missing credentials/enterprise or enrollment. |

Rate limits: 300 requests / 15 min per IP under `/api`; `POST /api/auth/login` allows 10
**failed** attempts per 15 min per IP (successful logins are not counted).

## Health

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | No auth. `200 {status:"ok",database:"connected",time}` or `503 {status:"degraded",database:"unavailable",time}`. |

## Auth

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | `{ email, password }` | `200 { admin, expiresAt, provider }` + `Set-Cookie`. `401 INVALID_CREDENTIALS`. `provider` = `{ activeProvider, isDemo, demoEnabled, androidConfigured, androidEnterpriseName, androidLastError }` (lightweight summary; `activeProvider` defaults to `ANDROID_MANAGEMENT`, `isDemo`/`demoEnabled` are `false` unless the legacy simulation was explicitly enabled). |
| POST | `/api/auth/logout` | — | `200 { message }`, clears cookie, revokes session. Requires auth. |
| GET | `/api/auth/me` | — | `200 { admin, expiresAt, provider }`. `401` when signed out. |

`admin` is `{ id, name, email, role, lastLoginAt, createdAt, updatedAt }` — never includes the
password hash.

## Dashboard

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/dashboard` | `{ stats, attention, recentActivity, provider, ... }` — all computed live from the database: device counts, availability, enrollment, connection, sync status counts (`synced`, `pending`, `failed`, `notConfigured`, plus legacy `demoSimulated` which is `0` in normal operation), rentals/overdue, needs-attention devices and recent audit entries. |

## Devices

Device `managementProvider`: `ANDROID_MANAGEMENT` (real; the default and only mode for new
devices), `UNMANAGED` (legacy record with no provider — never controllable) or legacy `DEMO`
(only if the server operator explicitly set `ENABLE_DEMO_MODE=true`). `enrollmentStatus`:
`NOT_ENROLLED`, `PENDING`, `ENROLLED`, `FAILED`. `connectionStatus`: `ONLINE`, `OFFLINE`,
`UNKNOWN`. `availability`: `AVAILABLE`, `RENTED`, `MAINTENANCE`. Device policy `syncStatus`:
`NOT_CONFIGURED`, `PENDING`, `SYNCED`, `FAILED` (plus legacy `DEMO_SIMULATED`, which only
the opt-in simulation can produce).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/devices` | `?includeArchived=true&provider=&enrollmentStatus=&connectionStatus=&availability=&search=` | `{ items, total }`. Each item includes `devicePolicy.policy` (current policy summary) and `rentals` (latest first). Archived devices are hidden unless `includeArchived=true`. |
| POST | `/api/devices` | `{ name, model, androidVersion, serialNumber?, deviceCode?, notes? }` | `201 { device }`. `deviceCode` auto-generates as `PHONE-001`-style when omitted and is never reused; `managementProvider` = `ANDROID_MANAGEMENT`. |
| GET | `/api/devices/:id` | — | `{ device }` with `policy` (assigned policy + `assignment`), `groups`, `rentals` (newest first), `enrollmentQrData` only while `PENDING` with an unexpired token. |
| PUT | `/api/devices/:id` | any of `{ name, model, androidVersion, serialNumber, notes }` | `{ device }`. Archived → `409 DEVICE_ARCHIVED`. |
| DELETE | `/api/devices/:id` | — | Soft-retires the device (`archivedAt` set), keeps history: `{ message, device }`. Active rental → `409 CONFLICT`. Already archived → `409 CONFLICT`. |
| GET | `/api/devices/:id/status` | — | `{ status }` — reads live state from Google for the enrolled device and, if the phone has applied the latest published policy, promotes that policy from `PENDING` to `SYNCED` (`status.policyUpdated`). Not enrolled → `409 NOT_ENROLLED`; archived → `409 DEVICE_ARCHIVED`; unconfigured → `503 PROVIDER_NOT_CONFIGURED`. (Legacy opt-in DEMO returns `{ simulated: true, ... }`.) |
| GET | `/api/devices/:id/policies` | — | `{ deviceId, deviceCode, syncStatus, policyAssigned, policy }`. |
| PUT | `/api/devices/:id/policy` | `{ policyId: uuid \| null, syncNow?: boolean (default true) }` | Assign (or with `null` unassign). Assign → `{ assignment, device, message }`; unassign → `{ removed: true, device, message }`. |
| POST | `/api/devices/:id/sync` | `{}` | `{ result, device }`. `result` includes `syncStatus`, `appliedVersion`, `desiredVersion`, `providerPolicyName`, `providerPolicyVersion`, `simulated: false`, `message`. Publishes the policy to Google (`PATCH` policy + `PATCH` device `policyName`) and reads the device back: `SYNCED` only when `appliedPolicyName` matches and `appliedPolicyVersion` ≥ the published version in `ACTIVE`/`PROVISIONING`; otherwise `PENDING`. Unconfigured/not enrolled → `NOT_CONFIGURED`; Google errors → `FAILED` (keeping the last confirmed `appliedVersion`). |
| POST | `/api/devices/:id/enrollment` | `{ mode?: "WORK_PROFILE" \| "FULLY_MANAGED" }` (default `WORK_PROFILE`) | `201 { simulated: false, enrolled: false, enrollmentMode, tokenName, tokenValue, enrollmentLink, qrCode, expiresAt, message, device }` - one-time Android Management API enrollment token (`additionalData: device.id`; `policyName` is the device's published policy or `enterprises/{id}/policies/default`, created if missing; `allowPersonalUsage: PERSONAL_USAGE_ALLOWED` with `oneTimeOnly: false`, `duration: 86400s` (24 hours, retryable until expiry) for a work profile with no factory reset, or `PERSONAL_USAGE_DISALLOWED` with `oneTimeOnly: true`, `duration: 3600s` for fully managed). For work profile, the UI shows a single QR rendered from `enrollmentLink` (`https://enterprise.google.com/android/enroll?et=<token>`) so the phone's normal camera can open Google Play / Android Device Policy on an already-set-up phone; `tokenValue` is the manual code and `qrCode` is Google's raw provisioning payload. Fully-managed QR is scanned in the factory-reset setup wizard. Device becomes `enrollmentStatus: PENDING`; QR, manual code and expiry are stored (and only returned while the token is valid) until used or expired. Unconfigured → `503`, already enrolled → `409 ALREADY_ENROLLED`. |
| POST | `/api/devices/:id/enrollment/refresh` | `{}` | `{ found, simulated: false, enrollmentStatus, connectionStatus, message, policyUpdated, device }` — polls Google for the enrolled device and matches it by stored provider device name, token `additionalData`, enrollment token name or serial number. `found: false` keeps `PENDING` with an explanatory message until the phone checks in. |

Archived devices reject `PUT`, `POST .../sync`, `POST .../enrollment`,
`POST .../enrollment/refresh` and `GET .../status` with `409 DEVICE_ARCHIVED`.

## Applications (catalog)

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/applications` | — | `{ items, total }`; each item `{ id, packageName, appName, category, description, policyUsageCount, createdAt, updatedAt }`. |
| POST | `/api/applications` | `{ packageName, appName, category?, description? }` | `201 { application }`. Duplicate package → `409`. Package format: `com.example.app`. |

## Policies (App Restrictions)

A policy has `{ id, name, description, strictAllowlist, version, applications[] }`.
`applications[]` entries are `{ packageName, appName?, category?, access: "ALLOWED" | "BLOCKED", managedConfiguration? }`.
`appName` is required only for packages not already in the catalog (the app is then added to
the catalog). `managedConfiguration` is an optional JSON object (≤ 4000 chars) for `ALLOWED`
apps and is ignored for blocked apps. `version` starts at 1 and increments on each update.

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/policies` | — | `{ items, total }`. Each item adds `stats { allowedCount, blockedCount, assignedDeviceCount, assignedGroupCount }`, `groups`, `assignedDevices`. |
| POST | `/api/policies` | `{ name, description?, strictAllowlist?: true, applications?: [...] }` | `201 { policy }`. |
| GET | `/api/policies/:id` | — | `{ policy }` (decorated as above). |
| PUT | `/api/policies/:id` | `{ name, description?, strictAllowlist, applications }` (full replace) | `{ policy }` with version bumped. Assigned devices that have already been published to Google become `PENDING` with the new `desiredVersion`, keep the last confirmed `appliedVersion`, and clear the published provider version so an old remote version cannot confirm the new edit. Devices that never reached Google (not enrolled/unconfigured/`NOT_CONFIGURED`) stay `NOT_CONFIGURED`. |
| DELETE | `/api/policies/:id` | — | `{ message, ... }`. Assigned to an active device or group → `409 CONFLICT`. |
| POST | `/api/policies/:id/assign` | `{ deviceIds?: uuid[], groupIds?: uuid[], syncNow?: false }` | `{ message, assignment }`; `assignment` lists assigned devices and per-device `syncResults` when `syncNow` is true. |

## Device groups

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/groups` | — | `{ items, total }` — each group has `id, name, description, policyId, policy, memberCount, members, ...`. |
| POST | `/api/groups` | `{ name, description?, policyId?, deviceIds?: uuid[], syncNow?: false }` | `201 { group }`. Members receive the group's policy when one is set. |
| GET | `/api/groups/:id` | — | `{ group }`. |
| PUT | `/api/groups/:id` | any of `{ name, description, policyId, deviceIds, syncNow }` | `{ group, message }`. Setting/replacing `policyId` cascades the policy to current members; adding a member to a group with a policy assigns it. |
| DELETE | `/api/groups/:id` | — | `{ message, ... }`. Devices are kept; their policy assignment is unchanged. |

## Rentals

A rental includes `referenceNumber` (`RNT-YYYYMMDD-NNNN`), `customerName`,
`customerContact?`, `device`, `startDate`, `expectedReturnDate`, `actualReturnDate?`,
`status` (`RENTED`, `RETURNED`, `MAINTENANCE`, `AVAILABLE`), `notes?`.

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/rentals` | `?status=&deviceId=&search=` | `{ items, total }`; items include the device (`deviceCode`, `name`, …). |
| POST | `/api/rentals` | `{ deviceId, customerName, customerContact?, startDate, expectedReturnDate, status?: "RENTED" \| "MAINTENANCE", notes? }` | `201 { rental }`. Sets device availability to `RENTED` (or `MAINTENANCE`). Device already rented / archived → `409`. |
| GET | `/api/rentals/:id` | — | `{ rental }`. |
| PUT | `/api/rentals/:id` | any of `{ customerName, customerContact, startDate, expectedReturnDate, actualReturnDate, status: "AVAILABLE" \| "RENTED" \| "RETURNED" \| "MAINTENANCE", notes }` | `{ rental, message }`. `RETURNED` frees the device (`AVAILABLE`); `MAINTENANCE` marks it unavailable. |

## Audit logs

| Method | Path | Query | Response |
| --- | --- | --- | --- |
| GET | `/api/audit-logs` | `page` (default 1), `limit` (default 25, max 100), `action`, `entityType`, `search` | `{ items, total, page, limit, totalPages, actions: [{ action, count }] }`. Each item: `{ id, actor: { id, name, email } \| null, action, entityType, entityId, description, metadata, ipAddress, userAgent, createdAt }`. |

## Settings

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/settings` | — | `{ profile, shop, restrictionDefaults, provider, security }`. `provider` is the non-secret provider summary: `{ activeProvider, demoEnabled, providers[], demo: { available, label }, android: { configured, configError, hasCredentials, credentialEmail, projectId, enterpriseName, callbackUrl, lastVerifiedAt, lastError, pendingSignup, callbackUrlSuggestion }, securityNotice }`. With the default `ENABLE_DEMO_MODE=false`, `providers[]` contains only `ANDROID_MANAGEMENT` and `demo.available` is `false`. `callbackUrlSuggestion` is `<request-origin>/settings`, derived from the `Host` the admin is using. |
| PUT | `/api/settings/profile` | `{ name, email }` | `{ admin, message }`. |
| PUT | `/api/settings/password` | `{ currentPassword, newPassword, confirmPassword }` | Changes password (min 10 chars, upper + lower + digit, must differ from current), revokes other sessions. Wrong current/weak/new-same password → `422 VALIDATION_ERROR` with field details. |
| PUT | `/api/settings/shop` | `{ name, address?, phone?, email? }` | `{ shop, message }`. Empty email clears it. |
| GET | `/api/settings/restrictions` | — | `{ restrictionDefaults }` — `{ defaultStrictAllowlist, defaultBlockedPackages[] }`. |
| PUT | `/api/settings/restrictions` | `{ defaultStrictAllowlist, defaultBlockedPackages: packageName[] }` | `{ restrictionDefaults, message }`. |
| GET | `/api/settings/security` | — | `{ security }` — session/cookie policy, current session info, active session count, cookie name, transport note. |
| POST | `/api/settings/sessions/revoke-others` | `{}` | `{ revokedCount, message }` — signs out all other sessions of the admin. |
| PUT | `/api/settings/provider/active` | `{ provider: "ANDROID_MANAGEMENT" }` | `{ activeProvider, message, provider }`. `ANDROID_MANAGEMENT` may be selected even before credentials exist (devices stay `NOT_CONFIGURED` until Google is connected). `{ provider: "DEMO" }` → `409 DEMO_MODE_DISABLED` unless the server was started with `ENABLE_DEMO_MODE=true`. Affects only new device registrations. |
| PUT | `/api/settings/provider/android` | `{ serviceAccountJson?, projectId?, enterpriseName?, callbackUrl? }` | Saves config (credentials encrypted), then verifies against Google when credentials + enterprise name exist. `{ saved: true, verified, verificationError, message, provider }`. `callbackUrl` must be HTTPS, or HTTP on localhost. `422` with `details.serviceAccountJson` for invalid JSON. |
| POST | `/api/settings/provider/android/verify` | `{}` | `{ message, verification, provider }` or `503 PROVIDER_NOT_CONFIGURED` / `503 PROVIDER_API_ERROR`. |
| POST | `/api/settings/provider/android/signup` | `{ callbackUrl? }` | `{ url, callbackUrl, signupUrlName, message, provider }` — starts Google's enterprise sign-up. Requires a saved service account. |
| POST | `/api/settings/provider/android/complete-signup` | `{ enterpriseToken, enterpriseDisplayName? }` | `{ enterpriseName, displayName, message, provider }`. `409 SIGNUP_NOT_STARTED` when no sign-up is pending; `422` for a bad token. |

### Error codes specific to devices/providers

| Code | HTTP | Meaning |
| --- | --- | --- |
| `DEMO_MODE_DISABLED` | 409 | Legacy DEMO provider requested while `ENABLE_DEMO_MODE` is not `true` (the default). |
| `NOT_ENROLLED` | 409 | Live status requested for a device that has not completed Android Enterprise enrollment yet. |
| `ALREADY_ENROLLED` | 409 | A new enrollment QR/token was requested for a device that is already enrolled. |
| `DEVICE_ARCHIVED` | 409 | Device is retired; edits, sync, enrollment and status refresh are refused. |
| `PROVIDER_NOT_CONFIGURED` | 503 | The device's provider lacks credentials/enterprise or a remote device binding. Sync stores `NOT_CONFIGURED` instead of throwing; enrollment/status/verify/signup/activate throw. |
| `PROVIDER_API_ERROR` | 502 | Google rejected a call or could not be reached. The message includes Google's error text; sync records `FAILED` instead of throwing. |
| `SIGNUP_NOT_STARTED` | 409 | Complete-sign-up called without a prior sign-up start. |

## SPA fallback

When `client/dist/index.html` exists, any non-`/api` `GET` returns the React app. Unknown
`/api/*` routes return `404 { error: { code: "API_NOT_FOUND", ... } }`.
