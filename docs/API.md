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
| POST | `/api/auth/login` | `{ email, password }` | `200 { admin, expiresAt, provider }` + `Set-Cookie`. `401 INVALID_CREDENTIALS`. `provider` = `{ activeProvider, isDemo, androidConfigured, androidEnterpriseName, androidLastError }`. |
| POST | `/api/auth/logout` | — | `200 { message }`, clears cookie, revokes session. Requires auth. |
| GET | `/api/auth/me` | — | `200 { admin, expiresAt, provider }`. `401` when signed out. |

`admin` is `{ id, name, email, role, lastLoginAt, createdAt, updatedAt }` — never includes the
password hash.

## Dashboard

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/dashboard` | `{ stats, attention, recentActivity, provider, ... }` — all computed live from the database: device counts, availability, enrollment, connection, sync status counts (including `demoSimulated`), rentals/overdue, needs-attention devices and recent audit entries. |

## Devices

Device `managementProvider`: `DEMO` (simulation), `ANDROID_MANAGEMENT` (real), `UNMANAGED`
(no provider — never controllable). `enrollmentStatus`: `NOT_ENROLLED`, `PENDING`,
`ENROLLED`, `FAILED`. `connectionStatus`: `ONLINE`, `OFFLINE`, `UNKNOWN`. `availability`:
`AVAILABLE`, `RENTED`, `MAINTENANCE`. Device policy `syncStatus`: `NOT_CONFIGURED`,
`PENDING`, `SYNCED`, `FAILED`, `DEMO_SIMULATED`.

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/devices` | `?includeArchived=true&provider=&enrollmentStatus=&connectionStatus=&availability=&search=` | `{ items, total }`. Each item includes `devicePolicy.policy` (current policy summary) and `rentals` (latest first). Archived devices are hidden unless `includeArchived=true`. |
| POST | `/api/devices` | `{ name, model, androidVersion, serialNumber?, deviceCode?, notes? }` | `201 { device }`. `deviceCode` auto-generates as `PHONE-001`-style when omitted and is never reused; `managementProvider` = active provider. |
| GET | `/api/devices/:id` | — | `{ device }` with `policy` (assigned policy + `assignment`), `groups`, `rentals` (newest first), `enrollmentQrData` only while `PENDING` with an unexpired token. |
| PUT | `/api/devices/:id` | any of `{ name, model, androidVersion, serialNumber, notes }` | `{ device }`. Archived → `409 DEVICE_ARCHIVED`. |
| DELETE | `/api/devices/:id` | — | Soft-retires the device (`archivedAt` set), keeps history: `{ message, device }`. Active rental → `409 CONFLICT`. Already archived → `409 CONFLICT`. |
| GET | `/api/devices/:id/status` | — | `{ status }` — refreshes connection/enrollment state from the device's provider. DEMO returns `{ simulated: true, ... }`; archived → `409 DEVICE_ARCHIVED`; unconfigured Android → `503 PROVIDER_NOT_CONFIGURED`. |
| GET | `/api/devices/:id/policies` | — | `{ deviceId, deviceCode, syncStatus, policyAssigned, policy }`. |
| PUT | `/api/devices/:id/policy` | `{ policyId: uuid \| null, syncNow?: boolean (default true) }` | Assign (or with `null` unassign). Assign → `{ assignment, device, message }`; unassign → `{ removed: true, device, message }`. |
| POST | `/api/devices/:id/sync` | `{}` | `{ result, device }`. `result` includes `syncStatus`, `appliedVersion`, `simulated`, `message` and provider details. DEMO → `DEMO_SIMULATED`; unconfigured Android → `NOT_CONFIGURED`; Google errors → `FAILED`. |
| POST | `/api/devices/:id/enrollment` | `{}` | DEMO: `200 { simulated: true, enrolled: true, message }` (simulation only). Android: `201 { simulated: false, tokenName, qrCode, expiresAt, device }` — `qrCode` is payload data for a QR image that the phone scans in the setup wizard. |
| POST | `/api/devices/:id/enrollment/refresh` | `{}` | `{ simulated, enrollmentStatus, message, device }` — DEMO simulates, Android polls the provider for a matching device. |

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
| PUT | `/api/policies/:id` | `{ name, description?, strictAllowlist, applications }` (full replace) | `{ policy }` with version bumped. Assigned managed devices become `PENDING` with the new `desiredVersion` and keep `appliedVersion`; unmanaged/`NOT_CONFIGURED` devices stay `NOT_CONFIGURED`; demo devices become `PENDING` until re-synced. |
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
| GET | `/api/settings` | — | `{ profile, shop, restrictionDefaults, provider, security }`. `provider` is the non-secret provider summary: `{ activeProvider, providers[], demo, android: { configured, configError, hasCredentials, credentialEmail, projectId, enterpriseName, callbackUrl, lastVerifiedAt, lastError, pendingSignup, callbackUrlSuggestion }, securityNotice }`. |
| PUT | `/api/settings/profile` | `{ name, email }` | `{ admin, message }`. |
| PUT | `/api/settings/password` | `{ currentPassword, newPassword, confirmPassword }` | Changes password (min 10 chars, upper + lower + digit, must differ from current), revokes other sessions. Wrong current/weak/new-same password → `422 VALIDATION_ERROR` with field details. |
| PUT | `/api/settings/shop` | `{ name, address?, phone?, email? }` | `{ shop, message }`. Empty email clears it. |
| GET | `/api/settings/restrictions` | — | `{ restrictionDefaults }` — `{ defaultStrictAllowlist, defaultBlockedPackages[] }`. |
| PUT | `/api/settings/restrictions` | `{ defaultStrictAllowlist, defaultBlockedPackages: packageName[] }` | `{ restrictionDefaults, message }`. |
| GET | `/api/settings/security` | — | `{ security }` — session/cookie policy, current session info, active session count, cookie name, transport note. |
| POST | `/api/settings/sessions/revoke-others` | `{}` | `{ revokedCount, message }` — signs out all other sessions of the admin. |
| PUT | `/api/settings/provider/active` | `{ provider: "DEMO" \| "ANDROID_MANAGEMENT" }` | `{ activeProvider, message, provider }`. Activating `ANDROID_MANAGEMENT` requires a stored service-account key and a valid enterprise name, else `503 PROVIDER_NOT_CONFIGURED` (use "Verify connection" first to confirm they work). Affects only new device registrations. |
| PUT | `/api/settings/provider/android` | `{ serviceAccountJson?, projectId?, enterpriseName?, callbackUrl? }` | Saves config (credentials encrypted), then verifies against Google when credentials + enterprise name exist. `{ saved: true, verified, verificationError, message, provider }`. `callbackUrl` must be HTTPS, or HTTP on localhost. `422` with `details.serviceAccountJson` for invalid JSON. |
| POST | `/api/settings/provider/android/verify` | `{}` | `{ message, verification, provider }` or `503 PROVIDER_NOT_CONFIGURED` / `503 PROVIDER_API_ERROR`. |
| POST | `/api/settings/provider/android/signup` | `{ callbackUrl? }` | `{ url, callbackUrl, signupUrlName, message, provider }` — starts Google's enterprise sign-up. Requires a saved service account. |
| POST | `/api/settings/provider/android/complete-signup` | `{ enterpriseToken, enterpriseDisplayName? }` | `{ enterpriseName, displayName, message, provider }`. `409 SIGNUP_NOT_STARTED` when no sign-up is pending; `422` for a bad token. |

### Error codes specific to devices/providers

| Code | HTTP | Meaning |
| --- | --- | --- |
| `DEVICE_ARCHIVED` | 409 | Device is retired; edits, sync, enrollment and status refresh are refused. |
| `PROVIDER_NOT_CONFIGURED` | 503 | The device's provider lacks credentials/enterprise or a remote device binding. Sync stores `NOT_CONFIGURED` instead of throwing; enrollment/status/verify/signup/activate throw. |
| `PROVIDER_API_ERROR` | 502 | Google rejected a call or could not be reached. The message includes Google's error text; sync records `FAILED` instead of throwing. |
| `SIGNUP_NOT_STARTED` | 409 | Complete-sign-up called without a prior sign-up start. |

## SPA fallback

When `client/dist/index.html` exists, any non-`/api` `GET` returns the React app. Unknown
`/api/*` routes return `404 { error: { code: "API_NOT_FOUND", ... } }`.
