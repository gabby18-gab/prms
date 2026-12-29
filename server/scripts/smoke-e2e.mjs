/**
 * End-to-end smoke test for a running PRMS server.
 *
 * Usage:
 *   node scripts/smoke-e2e.mjs [baseUrl]
 *
 * It signs in with the seeded administrator, exercises every module through
 * the real HTTP API (the same endpoints the browser app calls), verifies the
 * SPA is served, and prints a pass/fail summary. It mutates data, so point it
 * at a disposable copy of the database (for example a clone of `prms`), never
 * at production. Credentials default to the seeded local administrator account
 * and can be overridden with SMOKE_EMAIL / SMOKE_PASSWORD.
 *
 * PRMS runs in real Android Enterprise mode by default. Without Google service
 * account credentials the smoke test verifies honest NOT_CONFIGURED / 503
 * behaviour rather than simulated success. Run it against a server started
 * with ENABLE_DEMO_MODE unset (the default).
 */
import assert from 'node:assert/strict';

const BASE = (process.argv[2] || process.env.SMOKE_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const EMAIL = process.env.SMOKE_EMAIL || 'admin@prms.local';
const PASSWORD = process.env.SMOKE_PASSWORD || 'Admin@12345!';

let cookie = '';
let passed = 0;
const failures = [];

function storeCookies(response) {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  for (const raw of cookies) {
    const pair = raw.split(';')[0];
    if (pair.startsWith('prms_session=')) cookie = pair;
  }
}

async function request(method, path, { body, headers = {}, expect = [200] } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  storeCookies(response);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  const allowed = Array.isArray(expect) ? expect : [expect];
  if (!allowed.includes(response.status)) {
    throw new Error(`${method} ${path} → HTTP ${response.status} (expected ${allowed.join('/')}): ${text.slice(0, 400)}`);
  }
  return { status: response.status, data, headers: response.headers };
}

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
}

const isoDay = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString();
};

const unique = Date.now().toString(36).toUpperCase().slice(-6);

async function main() {
  console.log(`PRMS smoke test against ${BASE}\n`);

  await step('SPA shell is served at / with security headers', async () => {
    const res = await request('GET', '/', { expect: 200 });
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    assert.match(String(res.data), /<div id="root">/);
    assert.ok(res.headers.get('content-security-policy'), 'CSP header missing');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  await step('SPA fallback serves index.html for client routes', async () => {
    const res = await request('GET', '/settings', { expect: 200 });
    assert.match(String(res.data), /<div id="root">/);
  });

  await step('Unknown API routes return a JSON 404', async () => {
    const res = await request('GET', '/api/does-not-exist', { expect: 404 });
    assert.equal(res.data.error.code, 'API_NOT_FOUND');
  });

  await step('Health check reports database connected', async () => {
    const res = await request('GET', '/api/health', { expect: 200 });
    assert.equal(res.data.status, 'ok');
  });

  await step('Protected routes reject anonymous access', async () => {
    await request('GET', '/api/devices', { expect: 401 });
    await request('GET', '/api/dashboard', { expect: 401 });
  });

  await step('Login rejects a wrong password', async () => {
    const res = await request('POST', '/api/auth/login', {
      body: { email: EMAIL, password: 'definitely-wrong-password' },
      expect: 401,
    });
    assert.equal(res.data.error.code, 'INVALID_CREDENTIALS');
  });

  await step('Login succeeds, sets an HttpOnly SameSite=Strict cookie, returns provider summary', async () => {
    const res = await request('POST', '/api/auth/login', { body: { email: EMAIL, password: PASSWORD } });
    assert.equal(res.data.admin.email, EMAIL);
    assert.ok(!('passwordHash' in res.data.admin), 'password hash leaked');
    assert.equal(res.data.provider.activeProvider, 'ANDROID_MANAGEMENT');
    assert.equal(res.data.provider.isDemo, false);
    const rawCookie = res.headers.getSetCookie().find((c) => c.startsWith('prms_session='));
    assert.ok(rawCookie, 'session cookie not set');
    assert.match(rawCookie, /HttpOnly/i);
    assert.match(rawCookie, /SameSite=Strict/i);
  });

  await step('GET /api/auth/me returns admin and provider summary', async () => {
    const res = await request('GET', '/api/auth/me');
    assert.equal(res.data.admin.email, EMAIL);
    assert.equal(res.data.provider.activeProvider, 'ANDROID_MANAGEMENT');
    assert.equal(res.data.provider.isDemo, false);
    assert.equal(res.data.provider.demoEnabled, false);
  });

  let deviceId;
  let policyId;
  let groupId;
  let rentalId;

  await step('Dashboard metrics load from the database', async () => {
    const res = await request('GET', '/api/dashboard');
    assert.equal(typeof res.data.stats.totalDevices, 'number');
    assert.ok(Array.isArray(res.data.attention));
    assert.ok(res.data.provider);
    assert.equal(res.data.provider.activeProvider, 'ANDROID_MANAGEMENT');
    assert.equal(res.data.provider.isDemo, false);
  });

  await step('Device list supports filters and includeArchived', async () => {
    const res = await request('GET', '/api/devices');
    assert.ok(Array.isArray(res.data.items));
    const managed = await request('GET', '/api/devices?provider=ANDROID_MANAGEMENT&availability=AVAILABLE');
    assert.ok(managed.data.items.every((d) => d.managementProvider === 'ANDROID_MANAGEMENT' && d.availability === 'AVAILABLE'));
    // DEMO is a legacy filter value; no simulated devices exist in real mode.
    const demoFilter = await request('GET', '/api/devices?provider=DEMO');
    assert.equal(demoFilter.data.total, 0);
  });

  await step('Register a device (auto code, Android Enterprise provider)', async () => {
    const res = await request('POST', '/api/devices', {
      body: { name: `Smoke Phone ${unique}`, model: 'Pixel 7a', androidVersion: '14', serialNumber: `SMOKE-${unique}` },
      expect: 201,
    });
    assert.equal(res.data.device.managementProvider, 'ANDROID_MANAGEMENT');
    assert.equal(res.data.device.enrollmentStatus, 'NOT_ENROLLED');
    assert.match(res.data.device.deviceCode, /^PHONE-\d{3,}$/);
    deviceId = res.data.device.id;
  });

  await step('Device validation errors return 422 with field details', async () => {
    const res = await request('POST', '/api/devices', { body: { name: 'x' }, expect: 422 });
    assert.equal(res.data.error.code, 'VALIDATION_ERROR');
    assert.ok(res.data.error.details.model);
  });

  await step('Device detail returns full shape for the detail page', async () => {
    const res = await request('GET', `/api/devices/${deviceId}`);
    const device = res.data.device;
    assert.equal(device.id, deviceId);
    assert.equal(device.policy, null);
    assert.ok(Array.isArray(device.groups));
    assert.ok(Array.isArray(device.rentals));
  });

  await step('Update a device', async () => {
    const res = await request('PUT', `/api/devices/${deviceId}`, { body: { androidVersion: '15', notes: 'Smoke test unit' } });
    assert.equal(res.data.device.androidVersion, '15');
  });

  await step('Application catalog lists seeded apps and creates a custom app', async () => {
    const res = await request('GET', '/api/applications');
    assert.ok(res.data.items.length >= 1);
    const created = await request('POST', '/api/applications', {
      body: { packageName: `com.prms.smoke${unique.toLowerCase()}`, appName: 'PRMS Smoke App', category: 'Testing' },
      expect: 201,
    });
    assert.equal(created.data.application.packageName, `com.prms.smoke${unique.toLowerCase()}`);
  });

  await step('Create a strict policy with blocked and allowed apps', async () => {
    const res = await request('POST', '/api/policies', {
      body: {
        name: `SMOKE POLICY ${unique}`,
        description: 'Created by smoke test',
        strictAllowlist: true,
        applications: [
          { packageName: 'com.roblox.client', access: 'BLOCKED' },
          { packageName: 'com.android.chrome', access: 'ALLOWED' },
          { packageName: 'com.android.settings', appName: 'Settings', access: 'ALLOWED' },
        ],
      },
      expect: 201,
    });
    assert.equal(res.data.policy.version, 1);
    assert.equal(res.data.policy.stats.blockedCount, 1);
    assert.equal(res.data.policy.stats.allowedCount, 2);
    policyId = res.data.policy.id;
  });

  await step('Device policy stays PENDING after assignment with syncNow=false', async () => {
    const res = await request('PUT', `/api/devices/${deviceId}/policy`, { body: { policyId, syncNow: false } });
    assert.equal(res.data.device.policy.assignment.syncStatus, 'PENDING');
    assert.equal(res.data.device.policy.assignment.appliedVersion, null);
  });

  await step('Sync without Google credentials reports NOT_CONFIGURED, never SYNCED or simulated', async () => {
    const res = await request('POST', `/api/devices/${deviceId}/sync`, { body: {} });
    assert.equal(res.data.result.syncStatus, 'NOT_CONFIGURED');
    assert.equal(res.data.result.simulated, false);
    assert.equal(res.data.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');
    assert.equal(res.data.device.policy.assignment.appliedVersion, null);
    assert.match(res.data.result.message, /not configured|Settings/i);
  });

  await step('Enrollment, status and enrollment refresh require a connected Android Enterprise provider', async () => {
    const enroll = await request('POST', `/api/devices/${deviceId}/enrollment`, { body: {}, expect: 503 });
    assert.equal(enroll.data.error.code, 'PROVIDER_NOT_CONFIGURED');
    const status = await request('GET', `/api/devices/${deviceId}/status`, { expect: 503 });
    assert.equal(status.data.error.code, 'PROVIDER_NOT_CONFIGURED');
    const refresh = await request('POST', `/api/devices/${deviceId}/enrollment/refresh`, { body: {}, expect: 503 });
    assert.equal(refresh.data.error.code, 'PROVIDER_NOT_CONFIGURED');
    const detail = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(detail.data.device.enrollmentStatus, 'NOT_ENROLLED');
  });

  await step('Updating a policy bumps version; a device that never reached Google stays NOT_CONFIGURED', async () => {
    const res = await request('PUT', `/api/policies/${policyId}`, {
      body: {
        name: `SMOKE POLICY ${unique}`,
        description: 'Updated by smoke test',
        strictAllowlist: false,
        applications: [
          { packageName: 'com.roblox.client', access: 'BLOCKED' },
          { packageName: 'com.android.chrome', access: 'ALLOWED' },
        ],
      },
    });
    assert.equal(res.data.policy.version, 2);
    assert.equal(res.data.policy.strictAllowlist, false);
    const device = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(device.data.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');
    assert.equal(device.data.device.policy.assignment.desiredVersion, 2);
    assert.equal(device.data.device.policy.assignment.appliedVersion, null);
  });

  await step('Creating a group with a policy cascades and syncs members', async () => {
    const res = await request('POST', '/api/groups', {
      body: {
        name: `Smoke Group ${unique}`,
        description: 'Temp',
        policyId,
        deviceIds: [deviceId],
        syncNow: true,
      },
      expect: 201,
    });
    assert.equal(res.data.group.memberCount, 1);
    assert.equal(res.data.group.policyId, policyId);
    groupId = res.data.group.id;
    const device = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(device.data.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');
    assert.equal(device.data.device.groups[0].id, groupId);
  });

  await step('Group detail and update member list', async () => {
    const res = await request('PUT', `/api/groups/${groupId}`, {
      body: { name: `Smoke Group ${unique} B`, description: '', deviceIds: [], policyId: null },
    });
    assert.equal(res.data.group.name, `Smoke Group ${unique} B`);
    assert.equal(res.data.group.memberCount, 0);
    assert.equal(res.data.group.policyId, null);
  });

  await step('Assigned policy cannot be deleted (409)', async () => {
    const res = await request('DELETE', `/api/policies/${policyId}`, { expect: 409 });
    assert.equal(res.data.error.code, 'CONFLICT');
  });

  await step('Device groups can be deleted without touching devices', async () => {
    await request('DELETE', `/api/groups/${groupId}`);
    const device = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(device.data.device.groups.length, 0);
    assert.equal(device.data.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');
  });

  await step('Create a rental; device becomes RENTED and cannot be rented twice', async () => {
    const res = await request('POST', '/api/rentals', {
      body: {
        deviceId,
        customerName: 'Smoke Tester',
        customerContact: '0917 000 0000',
        startDate: isoDay(-1),
        expectedReturnDate: isoDay(2),
        status: 'RENTED',
        notes: 'Smoke rental',
      },
      expect: 201,
    });
    assert.equal(res.data.rental.status, 'RENTED');
    assert.match(res.data.rental.referenceNumber, /^RNT-\d{8}-\d{4}$/);
    rentalId = res.data.rental.id;
    const device = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(device.data.device.availability, 'RENTED');
    const conflict = await request('POST', '/api/rentals', {
      body: {
        deviceId,
        customerName: 'Second Renter',
        startDate: isoDay(0),
        expectedReturnDate: isoDay(1),
      },
      expect: 409,
    });
    assert.equal(conflict.data.error.code, 'CONFLICT');
  });

  await step('Active rental blocks retiring the device (409)', async () => {
    const res = await request('DELETE', `/api/devices/${deviceId}`, { expect: 409 });
    assert.match(res.data.error.message, /active rental/i);
  });

  await step('Returning a rental makes the device AVAILABLE again', async () => {
    const res = await request('PUT', `/api/rentals/${rentalId}`, { body: { status: 'RETURNED', actualReturnDate: isoDay(0) } });
    assert.equal(res.data.rental.status, 'RETURNED');
    const device = await request('GET', `/api/devices/${deviceId}`);
    assert.equal(device.data.device.availability, 'AVAILABLE');
  });

  await step('Retiring a device soft-deletes it and keeps it readable', async () => {
    await request('DELETE', `/api/devices/${deviceId}`);
    const detail = await request('GET', `/api/devices/${deviceId}`);
    assert.ok(detail.data.device.archivedAt);
    assert.equal(detail.data.device.rentals.length, 1);
    const list = await request('GET', '/api/devices');
    assert.ok(!list.data.items.some((d) => d.id === deviceId), 'retired device should be hidden by default');
    const all = await request('GET', '/api/devices?includeArchived=true');
    assert.ok(all.data.items.some((d) => d.id === deviceId));
  });

  await step('Archived devices reject edits, sync, enrollment and refresh (409 DEVICE_ARCHIVED)', async () => {
    for (const [method, path, body] of [
      ['PUT', `/api/devices/${deviceId}`, { name: 'Nope' }],
      ['POST', `/api/devices/${deviceId}/sync`, {}],
      ['POST', `/api/devices/${deviceId}/enrollment`, {}],
      ['POST', `/api/devices/${deviceId}/enrollment/refresh`, {}],
      ['GET', `/api/devices/${deviceId}/status`, undefined],
    ]) {
      const res = await request(method, path, { body, expect: 409 });
      assert.equal(res.data.error.code, 'DEVICE_ARCHIVED', `${method} ${path} returned ${res.data.error.code}`);
    }
  });

  await step('Unassigning the device policy succeeds and the policy can then be deleted', async () => {
    const unassign = await request('PUT', `/api/devices/${deviceId}/policy`, { body: { policyId: null } });
    assert.equal(unassign.data.removed, true);
    assert.equal(unassign.data.device.policy, null);
    await request('DELETE', `/api/policies/${policyId}`);
  });

  await step('Rental list supports status and search filters', async () => {
    const returned = await request('GET', '/api/rentals?status=RETURNED&search=Smoke');
    assert.ok(returned.data.items.some((r) => r.id === rentalId));
  });

  await step('Audit logs are paginated and contain entries for the actions above', async () => {
    const res = await request('GET', '/api/audit-logs?page=1&limit=10&action=DEVICE_REGISTERED');
    assert.ok(res.data.items.length >= 1);
    assert.ok(res.data.items.every((entry) => entry.action === 'DEVICE_REGISTERED'));
    assert.ok(Array.isArray(res.data.actions));
    assert.ok(res.data.totalPages >= 1);
    const serialized = JSON.stringify(res.data);
    assert.ok(!serialized.includes('passwordHash'), 'password hash leaked in audit logs');
    assert.ok(!serialized.includes('prms_session='), 'session token leaked in audit logs');
  });

  await step('Settings bundle exposes profile, shop, restriction defaults, provider, security', async () => {
    const res = await request('GET', '/api/settings');
    assert.equal(res.data.profile.email, EMAIL);
    assert.ok(res.data.shop.name);
    assert.ok(Array.isArray(res.data.restrictionDefaults.defaultBlockedPackages));
    assert.equal(res.data.provider.activeProvider, 'ANDROID_MANAGEMENT');
    assert.equal(res.data.provider.demoEnabled, false);
    assert.equal(res.data.provider.android.configured, false);
    assert.deepEqual(res.data.provider.providers.map((p) => p.key), ['ANDROID_MANAGEMENT']);
    assert.ok(res.data.security.cookieName);
    assert.ok(!JSON.stringify(res.data).includes('private_key'), 'service-account key leaked to browser');
  });

  await step('Shop info and restriction defaults can be updated', async () => {
    const shop = await request('PUT', '/api/settings/shop', {
      body: { name: `Smoke Shop ${unique}`, address: '1 Test Street', phone: '0917 111 2222' },
    });
    assert.equal(shop.data.shop.name, `Smoke Shop ${unique}`);
    const defaults = await request('PUT', '/api/settings/restrictions', {
      body: { defaultStrictAllowlist: false, defaultBlockedPackages: ['com.roblox.client', 'com.mojang.minecraftpe'] },
    });
    assert.equal(defaults.data.restrictionDefaults.defaultStrictAllowlist, false);
    assert.equal(defaults.data.restrictionDefaults.defaultBlockedPackages.length, 2);
  });

  await step('Provider configuration validation and honest unconfigured errors', async () => {
    const badJson = await request('PUT', '/api/settings/provider/android', {
      body: { serviceAccountJson: '{not json' },
      expect: 422,
    });
    assert.ok(badJson.data.error.details.serviceAccountJson);

    const badCallback = await request('PUT', '/api/settings/provider/android', {
      body: { callbackUrl: 'http://example.com/callback' },
      expect: 422,
    });
    assert.ok(badCallback.data.error.details.callbackUrl);

    // Android Enterprise is the only real provider and stays selectable before credentials exist.
    const activate = await request('PUT', '/api/settings/provider/active', { body: { provider: 'ANDROID_MANAGEMENT' }, expect: 200 });
    assert.equal(activate.data.activeProvider, 'ANDROID_MANAGEMENT');

    // The legacy demo simulation cannot be activated unless the server was started with ENABLE_DEMO_MODE=true.
    const demo = await request('PUT', '/api/settings/provider/active', { body: { provider: 'DEMO' }, expect: 409 });
    assert.equal(demo.data.error.code, 'DEMO_MODE_DISABLED');

    const verify = await request('POST', '/api/settings/provider/android/verify', { body: {}, expect: 503 });
    assert.equal(verify.data.error.code, 'PROVIDER_NOT_CONFIGURED');

    const complete = await request('POST', '/api/settings/provider/android/complete-signup', {
      body: { enterpriseToken: 'fake-token-for-smoke-test' },
      expect: 409,
    });
    assert.equal(complete.data.error.code, 'SIGNUP_NOT_STARTED');
  });

  await step('Revoking other sessions and logout work', async () => {
    const revoke = await request('POST', '/api/settings/sessions/revoke-others', { body: {} });
    assert.equal(typeof revoke.data.revokedCount, 'number');
    await request('POST', '/api/auth/logout', { body: {} });
    cookie = '';
    await request('GET', '/api/auth/me', { expect: 401 });
  });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
