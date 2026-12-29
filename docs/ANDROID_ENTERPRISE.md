# Android Enterprise provider (Android Management API)

This document explains how PRMS controls real rental phones, what Google requires before
that works, and how to set it up and troubleshoot it. It also lists what PRMS deliberately
does **not** do.

> Google's products, eligibility rules, quotas and console layouts change over time. Treat
> this page as a practical guide written from the Android Management API's public behaviour;
> always confirm the current requirements in Google's official documentation and Google Cloud
> console before relying on them for a business rollout.

---

## 1. What the real provider is

PRMS talks directly to Google's **Android Management API** using a Google Cloud service
account. Google's own built-in **Android Device Policy** app (the device policy controller)
does the on-device work. PRMS does not ship its own agent, does not need root, and does not
install anything on the renter's phone beyond what Google's zero-touch/factory-reset
enrollment does.

- Two enrollment modes are supported, chosen per device before generating the QR:
  - **Work profile (default, no factory reset)** - Google's `PERSONAL_USAGE_ALLOWED` token.
    The PRMS page shows a QR code that encodes Google's enrollment link
    (`https://enterprise.google.com/android/enroll?et=...`), so the phone's normal camera/QR
    scanner can open it directly. That is the only QR on the page; the manual code and
    enrollment link are shown for typing into **Android Device Policy** or **Settings → Google
    → Set up & restore → Set up your work profile** (Google's `qrCode` payload remains stored
    on the device record/API for other tools). In Google Play / **Android Device Policy** (installed automatically or from
    the Play Store), the user follows the prompts. Google creates a managed work profile for
    the shop; the phone's personal apps and data stay untouched. Policy app rules apply to the
    work profile. The phone needs Google Play services and a Google account.
  - **Fully managed (factory reset)** - Google's `PERSONAL_USAGE_DISALLOWED` token, enrolled
    as a company-owned device owner from the first-boot wizard. Full control of the whole
    phone, but the phone must be **factory reset** first; enrollment wipes user data.
- A policy is a set of app rules. PRMS currently manages:
  - per-app `installType`: `BLOCKED` or `AVAILABLE` (apps to block vs apps the renter may
    install from the managed Play Store);
  - Play Store mode: `WHITELIST` (strict allowlist) or `BLACKLIST` (blocklist);
  - untrusted app installs: `DISALLOW_INSTALL` (strict) or `ALLOW_INSTALL_DEVICE_WIDE`
    (non-strict);
  - optional `managedConfiguration` JSON on `ALLOWED` apps.

PRMS does not configure kiosk mode, location reporting, network/VPN, password policies,
certificate installation, camera/microphone toggles or remote wipe. Anything not listed
above is not sent to Google. That is intentional: the product scope is "which apps may be
used on a rental phone", nothing more.

## 2. Eligibility, approval and quotas (do not assume automatic access)

PRMS has **no demo mode by default**. It registers every new device with Android Enterprise
and shows honest `NOT_CONFIGURED` / `PENDING` / `FAILED` states until Google is connected.
Google, not PRMS, controls who may use the Android Management API and how much. Before
promising real-device control to a shop, check all of the following with Google:

1. **Google Cloud project** — you need your own Google Cloud project with the **Android
   Management API enabled**. The API itself has no per-device licence fee, but the project
   is subject to Google Cloud terms and quotas.
2. **Google's Permissible Usage policy** — the Android Management API is intended for
   commercial EMM developers, Device Trust providers, OEMs, and organisations managing
   their own fleets. Google explicitly disallows some uses, including device
   financing/leasing controlled by payment status, monitoring or eavesdropping-only
   solutions, and solutions built and used **exclusively for first-party in-house
   applications**. A single phone-rental shop using PRMS only for its own rental phones
   may fall into grey areas of that policy. Read Google's current Permissible Usage terms
   and confirm eligibility with Google (or through the Android Enterprise response form
   referenced in Google's developer documentation) before relying on production access.
   Do not use PRMS to enforce payment status, spy on renters, or for any monitoring-only
   purpose.
3. **Sign-up account eligibility** — creating an enterprise uses Google's sign-up flow and
   a Google account that is not already tied to an Android Enterprise. A Google Workspace
   account is typical for a business; whether a personal Google account is accepted
   depends on Google's current rules. A single Google account can normally only manage a
   limited number of enterprises, and Google limits how many enterprise sign-ups an account
   or project can create. Treat sign-up access as something to verify, not a given.
4. **Device quota must be requested before the first phone enrolls** - Google requires a
   separate initial device quota request; a new project has no approved device quota until
   Google grants it, and any enrollment attempt fails on the phone with a generic
   "Couldn't set up your work profile" error. Submit the Android Enterprise response form
   (https://goo.gle/android-enterprise-response) with your project ID, enterprise ID, the
   number of devices (initial requests are for up to **500 devices**) and an honest business
   justification. Google can apply review, quota, suspension and revocation rules at any
   time; query limits are roughly **1,000 queries per 100 seconds per project** plus
   per-resource limits (about **60 queries per minute**). PRMS cannot bypass or grant this
   quota.
5. **EMM-specific features are a separate approval** — if you later want features that
   belong to the **Android Enterprise EMM program** (for example Google Play EMM APIs
   such as private app publishing, managed Play iframe integration, zero-touch reseller
   integration or advanced OEM config), Google requires an EMM partnership/approval. PRMS
   does not use any of those APIs, and being able to call the Android Management API does
   **not** imply EMM approval.
6. **Device availability and OEM rules** — use Google-certified Android devices. Many
   manufacturers and carriers impose their own restrictions on device-owner provisioning;
   some low-cost or grey-market devices cannot be enrolled. Verify with your supplier before
   buying a rental fleet.
7. **Organisation policies / consent** — fully managed enrollment makes the device
   organisation-owned. Inform renters and staff clearly; in some jurisdictions employment
   or privacy law requires a written policy. PRMS is a policy-enforcement tool for rental
   phones, not an employee-monitoring tool.

If Google does not approve the use case, PRMS will not bypass that. The provider shows
`NOT_CONFIGURED` / `FAILED` / `PENDING` rather than claiming success. (An optional legacy
simulation mode exists only when the server operator explicitly sets `ENABLE_DEMO_MODE=true`;
it never contacts a phone and is not part of normal operation.)

## 3. Credentials and setup checklist

### What you need

- [ ] A Google Cloud project (note its **project ID**, e.g. `my-rental-shop-123456`).
- [ ] The **Android Management API** enabled on that project (APIs & Services → Library).
- [ ] A **service account** in the project with a downloaded **JSON key**. Grant it
      permission to call the Android Management API (for example the Android Management
      API user role offered in IAM, or a custom role containing `androidmanagement.*`
      permissions; exact predefined role names can change, so check the IAM console).
- [ ] A public HTTPS **callback URL** for the Google sign-up flow (for local testing only,
      `http://localhost` is accepted by PRMS's validation — Google itself redirects the
      browser to it).
- [ ] A Google account for the sign-up wizard that is eligible under section 2.
- [ ] Rental phones: Google-certified, Android 6.0+ (newer is better) with Google Play
      services and the Google Play Store. Work profile enrollment (default) works on an
      already-set-up phone with a Google account and needs no factory reset. Fully managed
      enrollment is optional, requires Android 7.0+ and a **factory reset**, and works best
      with no existing Google accounts or other device-owner management.
- [ ] A `PROVIDER_ENCRYPTION_KEY` set in `server/.env` before saving any credentials.

### Step-by-step in PRMS

1. Sign in as administrator and open **Settings → Device provider**.
2. In **Android Enterprise connection**, paste the full service-account JSON. PRMS validates
   it, encrypts it with AES-256-GCM and stores only the ciphertext. It never sends the key
   back to the browser. Set/confirm the **project ID** (read from the JSON when present).
3. If you already have an enterprise (e.g. `enterprises/LC01234567`), enter its **enterprise
   name** and click **Save & verify**. PRMS calls `GET enterprises/{id}` and only reports
   "Connected" if Google answers successfully.
4. If you do not have an enterprise yet, use **Start Google sign-up**:
   - PRMS calls `signupUrls.create` with your project ID and callback URL and returns a
     Google sign-up URL.
   - Open that URL, choose the Google account, complete the wizard (organisation name,
     etc.). Google redirects to your callback URL with an `enterpriseToken` query parameter.
   - PRMS's settings page pre-fills the token if you return to `/settings?enterpriseToken=…`
     and removes it from the address bar. If your callback goes elsewhere, copy the token
     value from the URL manually.
   - Paste the token and click **Complete sign-up**. PRMS calls `enterprises.create` and
     stores the resulting `enterprises/LC…` name.
   - Click **Verify connection**.
5. Android Enterprise is already the only real provider and the default for new devices, so
   there is nothing else to switch. The **Verify connection** badge turns green once the
   service-account key and enterprise are both valid.
6. Register each real phone while Android Enterprise is the active provider (Devices →
   Register device) and open its detail page. The default is **Work profile - no factory
   reset**; the alternative **Fully managed - factory reset** is under **Change enrollment
   method**. Click **Create enrollment QR**. Work-profile codes are valid for **24 hours**
   and can be retried until they expire; fully-managed codes are valid for **1 hour** and
   single-use. The page shows the token expiry and method.
7. Enroll the phone:
   - **Work profile (default):** on the already-set-up phone signed in with a Google
     account, scan the QR with the phone camera and open the enrollment link. Google Play
     installs/opens **Android Device Policy** and guides you through the work-profile setup.
     Alternatively open the enrollment link shown in PRMS on the phone, or type the code in
     the Android Device Policy app. It creates the shop work profile without deleting
     personal data. The phone needs Wi-Fi or mobile data.
   - **Fully managed:** factory reset the phone, tap the welcome screen six times in the
     same spot to start QR provisioning, connect to Wi-Fi, then scan the QR code. Google's
     Android Device Policy provisions the device as fully managed and wipes previous data.
8. Back in PRMS click **Check enrollment**. PRMS looks up the remote device by the
   `additionalData` marker (our device ID), enrollment token name or serial number. When it
   matches, the device shows **Enrolled** and its real state/last report time.
9. Assign a policy and click **Sync now**. The result shows **Synced** only when Google's
   device resource reports that it has applied the same policy name at the policy version
   PRMS published. Until then it stays **Pending**.

### How PRMS identifies and maps things

| PRMS | Android Management API |
| --- | --- |
| Local policy UUID | Remote policy name `enterprises/{enterprise}/policies/{policyId}` |
| Policy version (integer) | Remote policy `version` (assigned by Google on each PATCH) |
| Device policy `appliedVersion` | Remote device `appliedPolicyVersion` when `appliedPolicyName` matches |
| Enrollment / online status | Remote device `state`, `lastStatusReportTime`, `lastPolicySyncTime` |
| `ONLINE` | Enrolled, in an active state, and seen within `ONLINE_THRESHOLD_MINUTES` (default 15) |
| Enrollment token | `enterprise/enrollmentTokens` (`duration: 86400s` for work profile or `3600s` for fully managed, `additionalData: device.id`, `policyName` = the device's published policy or `enterprises/{id}/policies/default`, `oneTimeOnly: false` for work profile (retry until expiry) or `true` for fully managed, `allowPersonalUsage: PERSONAL_USAGE_ALLOWED` for work profile (default) or `PERSONAL_USAGE_DISALLOWED` for fully managed; stored on the device as `enrollmentMode`). Before token creation PRMS checks `policies/default` and creates it with `PATCH` if missing: a newly created enterprise has no policies, and a token whose implicit default policy does not exist makes the phone fail enrollment. |
| ALLOWED app | `applications[].installType = AVAILABLE` |
| BLOCKED app | `applications[].installType = BLOCKED` |
| Strict allowlist on | `playStoreMode = WHITELIST`, `advancedSecurityOverrides.untrustedAppsPolicy = DISALLOW_INSTALL` |
| Strict allowlist off | `playStoreMode = BLACKLIST`, `advancedSecurityOverrides.untrustedAppsPolicy = ALLOW_INSTALL_DEVICE_WIDE` |
| Managed configuration | `applications[].managedConfiguration` (only sent for ALLOWED apps) |

Sync sequence for one device (`POST /api/devices/:id/sync`):

1. `PATCH enterprises/{ent}/policies/{id}?updateMask=applications,playStoreMode,advancedSecurityOverrides.untrustedAppsPolicy`
   with the mapped body; Google returns the new policy `version`.
2. `PATCH enterprises/{ent}/devices/{deviceId}?updateMask=policyName` to assign the policy.
3. `GET` the device resource and compare `appliedPolicyName`, `appliedPolicyVersion` and
   state.
4. Only if the device confirms the policy name and a version **at least** the published
   version while in `ACTIVE`/`PROVISIONING` state does PRMS record `SYNCED`. Otherwise it
   records `PENDING` with an explanatory message. Any error is recorded as `FAILED` with
   the provider's message; a missing configuration/enterprise is `NOT_CONFIGURED`.

`AVAILABLE` means the renter *may* install the app from the managed Play Store; it does not
silently force-install apps. If you need an app present out of the box, install it on the
phone while configuring the rental, or extend the provider to use `FORCE_INSTALLED`.

## 4. Status reference

| Status | Meaning |
| --- | --- |
| `NOT_CONFIGURED` | Android provider has no usable credentials/enterprise, the device is not enrolled or has no policy yet, or (legacy) the device is unmanaged. Nothing was sent to Google. |
| `PENDING` | The policy was published to Google and assigned to the device, and the API has not yet reported that the phone applied the published version. A device that has never reached Google stays `NOT_CONFIGURED` after a policy edit rather than pretending to be pending. |
| `SYNCED` | The Android Management API reports `appliedPolicyName` = the published policy and `appliedPolicyVersion` ≥ the version published for the current desired version, with the device in `ACTIVE` / `PROVISIONING`. A later "check status" refresh also promotes `PENDING` to `SYNCED` once the phone has applied it. |
| `FAILED` | The provider returned an error (permissions, quota, invalid policy, device not enrolled, network…). The message is stored and shown; the last confirmed `appliedVersion` is kept. |
| `DEMO_SIMULATED` | Legacy optional simulation mode only (requires `ENABLE_DEMO_MODE=true`). Never displayed as "synced"; not produced in normal operation. |

## 5. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Saving the service-account JSON fails validation | Paste the complete downloaded JSON key (`type: service_account`, `client_email`, `private_key`). Re-download the key if it was truncated. |
| Verify fails with 403 / "Could not authenticate" | Android Management API not enabled on the project; service account lacks Android Management permissions; key revoked. Check Google Cloud IAM and API Library. |
| Verify fails with 404 | Enterprise name does not exist in this project or was mistyped. Enterprise names look like `enterprises/LC01234567`. |
| Google sign-up says the account is already managed or not eligible | Use a Google account not already bound to an Android Enterprise, or bind the existing enterprise name manually. See section 2. |
| "Complete sign-up" returns 409 `SIGNUP_NOT_STARTED` | The pending sign-up was lost (e.g. server restarted after a database reset, or credentials were changed). Start the sign-up flow again. |
| QR code expires before use | Work-profile codes last 24 hours and can be retried until they expire; fully-managed codes last 1 hour and are single-use. Generate a new QR code on the device page. |
| Phone shows "Couldn't set up your work profile - contact your IT department" | Check in this order: **(1) Google device quota** - a new Google Cloud project has no device quota until Google approves the initial request made with https://goo.gle/android-enterprise-response (see section 2); without it, every phone fails at this exact step even with a perfect QR. **(2) Enterprise policy** - the enterprise must have `policies/default`; PRMS creates it before issuing a token. **(3) Phone** - remove any old work profile, turn off app cloner/dual-apps, update Google Play services, free storage, restart, then enter the manual code in Android Device Policy or Settings → Google → Set up & restore → Set up your work profile. Some OPPO/ColorOS models do not support work profiles at all; if the Settings path is missing or the same error persists after quota approval and cleanup, use a different phone or fully managed (factory reset). |
| QR opens "site can't be reached" on the phone | The QR was created for **Fully managed** and scanned on a live phone, or a **Work profile** QR was scanned from inside the Android Device Policy app instead of the camera. Work-profile QRs encode the enrollment link and are meant for the phone camera; fully-managed QRs are only understood by the factory-reset setup wizard. Regenerate the QR with the matching method. |
| Work profile app cannot reach Google Play / Play Store missing | Work profile enrollment needs Google Play services and the Play Store on the phone (signed in with a Google account). Update Play services, sign in, and install Android Device Policy. |
| Work profile policy does not control personal apps | Expected: work-profile policies apply to the managed work profile only. Choose **Fully managed - factory reset** if you need whole-device control. |
| Device stays **Pending** after sync | The phone is offline or has not checked in yet. Bring it online on Wi-Fi, tap **Refresh status** / sync again. A newly created policy version also takes a little time to reach the device. |
| Policy shows **Failed** with a Google error | Read the message on the device page/activity log. Common causes: quota exceeded (429), invalid app package or managed-configuration value (400), device removed from the enterprise (404). |
| App is allowed but cannot be installed | The app must be available in managed Google Play for the enterprise's country/account. System/OEM apps behave differently; blocking system packages can be rejected or ignored by Android. |
| All syncs end `NOT_CONFIGURED` | Android Enterprise is not the active provider for that device, or credentials/enterprise were removed. A device's provider is fixed at registration. |
| Created an enterprise but devices show `UNMANAGED` | Those devices were registered before a provider existed or belong to another provider. Register the real phone while Android Enterprise mode is active. |

## 6. Privacy and acceptable use

PRMS and this provider integration are limited to application policy on rental phones,
enrolled either as a managed work profile (default, no factory reset) or as a fully managed
company-owned device. The policies PRMS creates do not request location, do not read
messages or accounts, do not capture screens or keystrokes, and do not grant camera or
microphone access to the shop. Do not extend the project to do those things. Tell renters
what is enforced (a short written notice is recommended), keep their personal accounts off
rental phones, and return devices to a clean state between rentals.

## 7. Extending the provider

`server/src/services/deviceManagement/androidEnterprise.provider.js` is the only file that
talks to Google. Useful extension points:

- Add more AM policy fields (kiosk, password quality, camera disabled, etc.) in `syncPolicy`
  and include them in `updateMask`; mirror the settings in the policy schema/editor.
- Add `FORCE_INSTALLED` support if you want PRMS to push a base set of apps.
- Add device actions (lock, reset, delete) as explicit admin-confirmed operations; note
  that factory reset deletes renter data and needs a clear confirmation flow.
- Keep the rule: never report `SYNCED` without a confirming read from Google.
