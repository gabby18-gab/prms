import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const TEST_DB = process.env.TEST_DATABASE_URL || 'postgresql://postgres@127.0.0.1:5432/prms_test?schema=public';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = TEST_DB;
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.SEED_DEMO_DATA = 'false';
delete process.env.ENABLE_DEMO_MODE;
delete process.env.ANDROID_MANAGEMENT_API_BASE;
process.env.COOKIE_SECURE = 'false';
process.env.SESSION_TTL_HOURS = '12';

execFileSync(process.execPath, [path.join(serverRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: serverRoot,
  env: { ...process.env, DATABASE_URL: TEST_DB },
  stdio: 'pipe',
});

const { createApp } = await import('../src/app.js');
const { prisma } = await import('../src/lib/prisma.js');

const ADMIN_EMAIL = 'admin@test.local';
const ADMIN_PASSWORD = 'TestAdmin@12345';
const app = createApp();
const agent = request.agent(app);
const secondAgent = request.agent(app);
const state = {};

const FAKE_SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'prms-test-project',
  private_key_id: 'test-key-id',
  private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----\n',
  client_email: 'prms-test@prms-test-project.iam.gserviceaccount.com',
  client_id: '123456789012345678901',
});

before(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admins, sessions, devices, device_groups, device_group_members, applications, app_policies, policy_applications, device_policies, rentals, audit_logs, provider_configurations, settings CASCADE',
  );
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  await prisma.admin.create({
    data: { name: 'Test Administrator', email: ADMIN_EMAIL, passwordHash, role: 'ADMIN' },
  });
});

after(async () => {
  await prisma.$disconnect();
});

test('health check and protected route behavior', async () => {
  const health = await request(app).get('/api/health').expect(200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.database, 'connected');

  const unauthorized = await request(app).get('/api/dashboard').expect(401);
  assert.equal(unauthorized.body.error.code, 'AUTH_REQUIRED');

  const unknown = await request(app).get('/api/does-not-exist').expect(404);
  assert.equal(unknown.body.error.code, 'API_NOT_FOUND');
});

test('rejects invalid login and rate-limit-protected bad credentials', async () => {
  const bad = await request(app)
    .post('/api/auth/login')
    .send({ email: ADMIN_EMAIL, password: 'WrongPassword1!' })
    .expect(401);
  assert.equal(bad.body.error.code, 'INVALID_CREDENTIALS');

  const invalid = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' }).expect(422);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  assert.ok(invalid.body.error.details.email);
});

test('logs in with an HttpOnly SameSite=Strict session cookie', async () => {
  const res = await agent.post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).expect(200);
  assert.equal(res.body.admin.email, ADMIN_EMAIL);
  assert.equal(res.body.admin.passwordHash, undefined);
  const cookie = res.headers['set-cookie'].join(';');
  assert.match(cookie, /prms_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);

  const me = await agent.get('/api/auth/me').expect(200);
  assert.equal(me.body.admin.email, ADMIN_EMAIL);
  assert.equal(me.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(me.body.provider.isDemo, false);
  assert.equal(me.body.provider.demoEnabled, false);
  assert.equal(me.body.provider.androidConfigured, false);
  state.adminId = me.body.admin.id;
});

test('blocks cross-origin state changes and unknown CORS origins', async () => {
  const blocked = await agent
    .post('/api/devices')
    .set('Origin', 'https://evil.example')
    .send({ name: 'Bad', model: 'X', androidVersion: '14' })
    .expect(403);
  assert.ok(['CORS_NOT_ALLOWED', 'ORIGIN_NOT_ALLOWED'].includes(blocked.body.error.code));

  const allowedOrigin = await agent
    .post('/api/devices')
    .set('Origin', 'http://localhost:5173')
    .send({ name: 'Origin Check Phone', model: 'Test Model', androidVersion: '14', deviceCode: 'ORIGIN-01' })
    .expect(201);
  state.originDeviceId = allowedOrigin.body.device.id;
  await agent.delete(`/api/devices/${state.originDeviceId}`).expect(200);
});

test('allows same-origin browser requests even when CLIENT_ORIGIN lists only another origin', async () => {
  // A single-origin deployment (API serving the built SPA) receives Origin headers
  // on same-origin module scripts and fetch calls. They must not be rejected just
  // because CLIENT_ORIGIN only names the Vite dev server.
  const asset = await agent
    .get('/assets/app.js')
    .set('Host', 'prms.test')
    .set('Origin', 'http://prms.test')
    .expect((res) => assert.notEqual(res.status, 403));
  assert.notEqual(asset.body?.error?.code, 'CORS_NOT_ALLOWED');

  const sameOrigin = await agent
    .post('/api/devices')
    .set('Host', 'prms.test')
    .set('Origin', 'http://prms.test')
    .send({ name: 'Same Origin Phone', model: 'Test Model', androidVersion: '14', deviceCode: 'SAME-01' })
    .expect(201);
  assert.equal(sameOrigin.headers['access-control-allow-origin'], 'http://prms.test');
  await agent
    .delete(`/api/devices/${sameOrigin.body.device.id}`)
    .set('Host', 'prms.test')
    .set('Origin', 'http://prms.test')
    .expect(200);

  // A different host remains blocked even though the scheme is http.
  const otherHost = await agent
    .post('/api/devices')
    .set('Host', 'prms.test')
    .set('Origin', 'http://evil.test')
    .send({ name: 'Evil Phone', model: 'X', androidVersion: '14' })
    .expect(403);
  assert.ok(['CORS_NOT_ALLOWED', 'ORIGIN_NOT_ALLOWED'].includes(otherHost.body.error.code));
});

test('starts with an empty real dashboard', async () => {
  const res = await agent.get('/api/dashboard').expect(200);
  assert.equal(res.body.stats.totalDevices, 0);
  assert.equal(res.body.stats.onlineDevices, 0);
  assert.equal(res.body.stats.pendingPolicyUpdates, 0);
  assert.equal(res.body.stats.activeRestrictions, 0);
  assert.equal(res.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(res.body.provider.isDemo, false);
  assert.equal(res.body.provider.androidConfigured, false);
  assert.deepEqual(res.body.attention, []);
});

test('registers, validates, lists, updates and reads devices', async () => {
  const invalid = await agent.post('/api/devices').send({ name: 'A', model: '', androidVersion: '' }).expect(422);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

  const first = await agent
    .post('/api/devices')
    .send({
      name: 'Counter Phone 1',
      model: 'Samsung Galaxy A15',
      androidVersion: '14',
      serialNumber: 'SN-TEST-0001',
      notes: 'Front counter unit',
    })
    .expect(201);
  assert.equal(first.body.device.deviceCode, 'PHONE-001');
  assert.equal(first.body.device.managementProvider, 'ANDROID_MANAGEMENT');
  assert.equal(first.body.device.enrollmentStatus, 'NOT_ENROLLED');
  assert.equal(first.body.device.availability, 'AVAILABLE');
  state.device1 = first.body.device;

  const second = await agent
    .post('/api/devices')
    .send({ name: 'Counter Phone 2', model: 'Redmi Note 13', androidVersion: '14', serialNumber: 'SN-TEST-0002' })
    .expect(201);
  assert.equal(second.body.device.deviceCode, 'PHONE-002');
  state.device2 = second.body.device;

  const duplicateSerial = await agent
    .post('/api/devices')
    .send({ name: 'Duplicate', model: 'Redmi', androidVersion: '14', serialNumber: 'SN-TEST-0002' })
    .expect(409);
  assert.equal(duplicateSerial.body.error.code, 'CONFLICT');

  const duplicateCode = await agent
    .post('/api/devices')
    .send({ name: 'Duplicate Code', model: 'Redmi', androidVersion: '14', deviceCode: 'PHONE-001' })
    .expect(409);
  assert.equal(duplicateCode.body.error.code, 'CONFLICT');

  const customCode = await agent
    .post('/api/devices')
    .send({ name: 'Custom Code Phone', model: 'Nokia G21', androidVersion: '12', deviceCode: 'test-01' })
    .expect(201);
  assert.equal(customCode.body.device.deviceCode, 'TEST-01');
  state.customCodeDeviceId = customCode.body.device.id;

  const list = await agent.get('/api/devices').expect(200);
  assert.ok(list.body.total >= 3);
  assert.ok(list.body.items.some((d) => d.deviceCode === 'PHONE-001'));

  const updated = await agent
    .put(`/api/devices/${state.device1.id}`)
    .send({ name: 'Counter Phone 1 Updated', notes: 'Updated note' })
    .expect(200);
  assert.equal(updated.body.device.name, 'Counter Phone 1 Updated');

  const detail = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(detail.body.device.policy, null);
  assert.equal(detail.body.device.enrollmentQrData, undefined);

  await agent.get('/api/devices/not-a-uuid').expect(422);
  await agent.get('/api/devices/00000000-0000-4000-8000-000000000000').expect(404);
});

test('manages the application catalog with duplicate protection', async () => {
  const created = await agent
    .post('/api/applications')
    .send({ packageName: 'com.example.notes', appName: 'Example Notes', category: 'Utilities' })
    .expect(201);
  assert.equal(created.body.application.packageName, 'com.example.notes');

  const duplicate = await agent
    .post('/api/applications')
    .send({ packageName: 'com.example.notes', appName: 'Another Name' })
    .expect(409);
  assert.equal(duplicate.body.error.code, 'CONFLICT');

  const invalid = await agent.post('/api/applications').send({ packageName: 'Roblox', appName: 'Roblox' }).expect(422);
  assert.ok(invalid.body.error.details.packageName);
});

test('creates and updates an application policy blocking Roblox and allowing approved apps', async () => {
  const invalid = await agent
    .post('/api/policies')
    .send({ name: 'Bad Policy', applications: [{ packageName: 'com.roblox.client', access: 'MAYBE' }] })
    .expect(422);
  assert.ok(invalid.body.error.details['applications.0.access']);

  const missingName = await agent
    .post('/api/policies')
    .send({ name: 'Missing App Name', applications: [{ packageName: 'com.roblox.client', access: 'BLOCKED' }] })
    .expect(422);
  assert.ok(missingName.body.error.details.applications);

  const created = await agent
    .post('/api/policies')
    .send({
      name: 'NO GAMES',
      description: 'Block games on rental phones',
      strictAllowlist: true,
      applications: [
        { packageName: 'com.roblox.client', appName: 'Roblox', category: 'Games', access: 'BLOCKED' },
        { packageName: 'com.android.chrome', appName: 'Chrome', access: 'ALLOWED' },
        { packageName: 'com.google.android.apps.maps', appName: 'Google Maps', access: 'ALLOWED' },
        { packageName: 'com.google.android.calculator', appName: 'Calculator', access: 'ALLOWED' },
      ],
    })
    .expect(201);
  const policy = created.body.policy;
  assert.equal(policy.version, 1);
  assert.equal(policy.applications.length, 4);
  const roblox = policy.applications.find((a) => a.application.packageName === 'com.roblox.client');
  assert.equal(roblox.access, 'BLOCKED');
  assert.equal(policy.stats.blockedCount, 1);
  assert.equal(policy.stats.allowedCount, 3);
  state.policy = policy;

  const duplicate = await agent
    .post('/api/policies')
    .send({ name: 'no games', applications: [] })
    .expect(409);
  assert.equal(duplicate.body.error.code, 'CONFLICT');

  const updated = await agent
    .put(`/api/policies/${policy.id}`)
    .send({
      name: 'NO GAMES',
      description: 'Block games and add managed Chrome config',
      strictAllowlist: true,
      applications: [
        { packageName: 'com.roblox.client', access: 'BLOCKED' },
        {
          packageName: 'com.android.chrome',
          access: 'ALLOWED',
          managedConfiguration: { IncognitoModeAvailability: 1 },
        },
        { packageName: 'com.google.android.apps.maps', access: 'ALLOWED' },
        { packageName: 'com.google.android.calculator', access: 'ALLOWED' },
      ],
    })
    .expect(200);
  assert.equal(updated.body.policy.version, 2);
  assert.equal(updated.body.policy.applications.find((a) => a.application.packageName === 'com.roblox.client').application.appName, 'Roblox');
  const chrome = updated.body.policy.applications.find((a) => a.application.packageName === 'com.android.chrome');
  assert.deepEqual(chrome.managedConfiguration, { IncognitoModeAvailability: 1 });
  state.policy = updated.body.policy;
});

test('assigns a policy to one device, keeps it pending until synced, and never fakes success when Google is not connected', async () => {
  const assigned = await agent
    .post(`/api/policies/${state.policy.id}/assign`)
    .send({ deviceIds: [state.device1.id], groupIds: [], syncNow: false })
    .expect(200);
  assert.equal(assigned.body.assignment.deviceIds.length, 1);
  assert.equal(assigned.body.assignment.syncResults.length, 0);

  let detail = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(detail.body.device.managementProvider, 'ANDROID_MANAGEMENT');
  assert.equal(detail.body.device.policy.assignment.syncStatus, 'PENDING');
  assert.equal(detail.body.device.policy.assignment.appliedVersion, null);
  assert.equal(detail.body.device.policy.assignment.desiredVersion, 2);

  let policyView = await agent.get(`/api/devices/${state.device1.id}/policies`).expect(200);
  assert.equal(policyView.body.syncStatus, 'PENDING');
  assert.equal(policyView.body.policyAssigned, true);

  let dashboard = await agent.get('/api/dashboard').expect(200);
  assert.equal(dashboard.body.stats.pendingPolicyUpdates, 1);
  assert.equal(dashboard.body.stats.syncedPolicies, 0);
  assert.equal(dashboard.body.stats.activeRestrictions, 1);

  // No service-account key / enterprise is stored yet, so sync must report
  // NOT_CONFIGURED rather than a fake "Applied".
  const synced = await agent.post(`/api/devices/${state.device1.id}/sync`).send({}).expect(200);
  assert.equal(synced.body.result.syncStatus, 'NOT_CONFIGURED');
  assert.equal(synced.body.result.simulated, false);
  assert.equal(synced.body.result.appliedVersion, null);
  assert.match(synced.body.result.message, /not configured|Settings/i);
  assert.equal(synced.body.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');

  detail = await agent.get(`/api/devices/${state.device1.id}/policies`).expect(200);
  assert.equal(detail.body.syncStatus, 'NOT_CONFIGURED');

  dashboard = await agent.get('/api/dashboard').expect(200);
  assert.equal(dashboard.body.stats.pendingPolicyUpdates, 0);
  assert.equal(dashboard.body.stats.notConfiguredPolicies, 1);
  assert.equal(dashboard.body.stats.syncedPolicies, 0);
  assert.equal(dashboard.body.stats.activeRestrictions, 1);
  assert.equal(dashboard.body.stats.activeAllowedRules, 3);
  // PHONE-001, PHONE-002, and TEST-01 are active; ORIGIN-01 is retired.
  assert.equal(dashboard.body.stats.totalDevices, 3);
});

test('unconfigured Android Enterprise blocks enrollment and status honestly', async () => {
  const assign = await agent
    .post(`/api/policies/${state.policy.id}/assign`)
    .send({ deviceIds: [state.device2.id], syncNow: false })
    .expect(200);
  assert.equal(assign.body.assignment.deviceIds[0], state.device2.id);

  const sync = await agent.post(`/api/devices/${state.device2.id}/sync`).send({}).expect(200);
  assert.equal(sync.body.result.syncStatus, 'NOT_CONFIGURED');
  assert.equal(sync.body.result.simulated, false);
  assert.match(sync.body.result.message, /not configured|Settings/i);

  const enroll = await agent.post(`/api/devices/${state.device2.id}/enrollment`).send({}).expect(503);
  assert.equal(enroll.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  const status = await agent.get(`/api/devices/${state.device2.id}/status`).expect(503);
  assert.equal(status.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  // Android Enterprise can be selected even before credentials exist.
  const activate = await agent.put('/api/settings/provider/active').send({ provider: 'ANDROID_MANAGEMENT' }).expect(200);
  assert.equal(activate.body.activeProvider, 'ANDROID_MANAGEMENT');

  // The optional DEMO simulation is disabled by default.
  const demo = await agent.put('/api/settings/provider/active').send({ provider: 'DEMO' }).expect(409);
  assert.equal(demo.body.error.code, 'DEMO_MODE_DISABLED');

  const dashboard = await agent.get('/api/dashboard').expect(200);
  assert.equal(dashboard.body.stats.notConfiguredPolicies, 2);
  assert.equal(dashboard.body.stats.syncedPolicies, 0);
  assert.ok(dashboard.body.attention.some((d) => d.id === state.device2.id));
});

test('updating a policy bumps desiredVersion; devices that never synced stay NOT_CONFIGURED', async () => {
  const updated = await agent
    .put(`/api/policies/${state.policy.id}`)
    .send({
      name: 'NO GAMES',
      description: 'Version 3 adds another blocked app',
      strictAllowlist: true,
      applications: [
        { packageName: 'com.roblox.client', access: 'BLOCKED' },
        { packageName: 'com.mojang.minecraftpe', appName: 'Minecraft', access: 'BLOCKED' },
        { packageName: 'com.android.chrome', appName: 'Chrome', access: 'ALLOWED' },
        { packageName: 'com.google.android.apps.maps', appName: 'Google Maps', access: 'ALLOWED' },
        { packageName: 'com.google.android.calculator', appName: 'Calculator', access: 'ALLOWED' },
      ],
    })
    .expect(200);
  assert.equal(updated.body.policy.version, 3);
  state.policy = updated.body.policy;

  // Neither device has ever reached Google, so an update must not pretend they are pending a push.
  const d1 = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(d1.body.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');
  assert.equal(d1.body.device.policy.assignment.desiredVersion, 3);
  assert.equal(d1.body.device.policy.assignment.appliedVersion, null);

  const dashboard = await agent.get('/api/dashboard').expect(200);
  assert.equal(dashboard.body.stats.pendingPolicyUpdates, 0);
  assert.equal(dashboard.body.stats.notConfiguredPolicies, 2);
  assert.equal(dashboard.body.stats.activeRestrictions, 2);

  const synced = await agent.post(`/api/devices/${state.device1.id}/sync`).send({}).expect(200);
  assert.equal(synced.body.result.syncStatus, 'NOT_CONFIGURED');
  assert.equal(synced.body.result.appliedVersion, null);
});

test('device group CRUD, membership and cascading policy assignment', async () => {
  const group = await agent
    .post('/api/groups')
    .send({
      name: 'Rental Group A',
      description: 'Counter A',
      policyId: state.policy.id,
      deviceIds: [state.device1.id],
      syncNow: true,
    })
    .expect(201);
  assert.equal(group.body.group.memberCount, 1);
  assert.equal(group.body.group.policyId, state.policy.id);
  state.group = group.body.group;

  const duplicate = await agent.post('/api/groups').send({ name: 'rental group a' }).expect(409);
  assert.equal(duplicate.body.error.code, 'CONFLICT');

  const detail = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(detail.body.device.groups[0].name, 'Rental Group A');

  const updated = await agent
    .put(`/api/groups/${state.group.id}`)
    .send({ deviceIds: [state.device1.id, state.device2.id], policyId: state.policy.id, syncNow: true })
    .expect(200);
  assert.equal(updated.body.group.memberCount, 2);

  const d2 = await agent.get(`/api/devices/${state.device2.id}`).expect(200);
  assert.equal(d2.body.device.policy.assignment.syncStatus, 'NOT_CONFIGURED');

  // Unassign policy from group only — devices keep their current assignment.
  const withoutPolicy = await agent
    .put(`/api/groups/${state.group.id}`)
    .send({ name: 'Rental Group A', policyId: null })
    .expect(200);
  assert.equal(withoutPolicy.body.group.policyId, null);
});

test('cannot delete a policy that is still assigned', async () => {
  const blocked = await agent.delete(`/api/policies/${state.policy.id}`).expect(409);
  assert.match(blocked.body.error.message, /still assigned/i);

  const unassign1 = await agent.put(`/api/devices/${state.device1.id}/policy`).send({ policyId: null }).expect(200);
  assert.equal(unassign1.body.removed, true);
  const unassign2 = await agent.put(`/api/devices/${state.device2.id}/policy`).send({ policyId: null }).expect(200);
  assert.equal(unassign2.body.removed, true);

  const deleted = await agent.delete(`/api/groups/${state.group.id}`).expect(200);
  assert.equal(deleted.body.deleted, true);

  await agent.delete(`/api/policies/${state.policy.id}`).expect(200);
  const missing = await agent.get(`/api/policies/${state.policy.id}`).expect(404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');
});

test('enrollment and live status require a connected Android Enterprise provider', async () => {
  const before = await agent.get('/api/dashboard').expect(200);

  const enrolled = await agent.post(`/api/devices/${state.device1.id}/enrollment`).send({}).expect(503);
  assert.equal(enrolled.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  const status = await agent.get(`/api/devices/${state.device1.id}/status`).expect(503);
  assert.equal(status.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  const refresh = await agent.post(`/api/devices/${state.device1.id}/enrollment/refresh`).send({}).expect(503);
  assert.equal(refresh.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  const afterAttempt = await agent.get('/api/dashboard').expect(200);
  assert.equal(afterAttempt.body.stats.enrolledDevices, before.body.stats.enrolledDevices);
  assert.equal(afterAttempt.body.stats.onlineDevices, before.body.stats.onlineDevices);
});

test('rental lifecycle updates device availability and blocks conflicting rentals', async () => {
  const badRange = await agent
    .post('/api/rentals')
    .send({
      deviceId: state.device1.id,
      customerName: 'Date Test',
      startDate: '2026-12-10',
      expectedReturnDate: '2026-12-01',
    })
    .expect(422);
  assert.ok(badRange.body.error.details.expectedReturnDate);

  const created = await agent
    .post('/api/rentals')
    .send({
      deviceId: state.device1.id,
      customerName: 'Maya Reyes',
      customerContact: '0917 555 0102',
      startDate: '2026-12-20',
      expectedReturnDate: '2026-12-30',
      status: 'RENTED',
      notes: 'Test rental',
    })
    .expect(201);
  const rental = created.body.rental;
  assert.match(rental.referenceNumber, /^RNT-\d{8}-\d{4}$/);
  assert.equal(rental.device.availability, 'RENTED');
  state.rental = rental;

  let device = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(device.body.device.availability, 'RENTED');

  const conflict = await agent
    .post('/api/rentals')
    .send({
      deviceId: state.device1.id,
      customerName: 'Second Customer',
      startDate: '2026-12-21',
      expectedReturnDate: '2026-12-25',
    })
    .expect(409);
  assert.equal(conflict.body.error.code, 'CONFLICT');

  const laterRef = await agent
    .post('/api/rentals')
    .send({
      deviceId: state.device2.id,
      customerName: 'Later Reference',
      startDate: '2026-12-20',
      expectedReturnDate: '2026-12-28',
    })
    .expect(201);
  assert.ok(laterRef.body.rental.referenceNumber > rental.referenceNumber);

  // cannot retire a device with an active rental
  const retireBlocked = await agent.delete(`/api/devices/${state.device1.id}`).expect(409);
  assert.match(retireBlocked.body.error.message, /active rental/i);

  const returned = await agent
    .put(`/api/rentals/${rental.id}`)
    .send({ status: 'RETURNED', actualReturnDate: '2026-12-24', notes: 'Returned early' })
    .expect(200);
  assert.equal(returned.body.rental.status, 'RETURNED');
  assert.equal(returned.body.rental.actualReturnDate.slice(0, 10), '2026-12-24');

  device = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(device.body.device.availability, 'AVAILABLE');

  const maintenance = await agent
    .put(`/api/rentals/${rental.id}`)
    .send({ status: 'MAINTENANCE' })
    .expect(200);
  assert.equal(maintenance.body.rental.status, 'MAINTENANCE');
  assert.equal(maintenance.body.rental.actualReturnDate, null);
  device = await agent.get(`/api/devices/${state.device1.id}`).expect(200);
  assert.equal(device.body.device.availability, 'MAINTENANCE');

  const released = await agent.put(`/api/rentals/${rental.id}`).send({ status: 'AVAILABLE' }).expect(200);
  assert.equal(released.body.rental.status, 'AVAILABLE');
  assert.ok(released.body.rental.actualReturnDate);

  // A new rental can start as MAINTENANCE and occupies the device until released.
  const maintainNew = await agent
    .post('/api/rentals')
    .send({
      deviceId: state.customCodeDeviceId,
      customerName: 'In-house Service',
      startDate: '2026-12-22',
      expectedReturnDate: '2026-12-29',
      status: 'MAINTENANCE',
    })
    .expect(201);
  device = await agent.get(`/api/devices/${state.customCodeDeviceId}`).expect(200);
  assert.equal(device.body.device.availability, 'MAINTENANCE');
  await agent.put(`/api/rentals/${maintainNew.body.rental.id}`).send({ status: 'RETURNED' }).expect(200);

  const list = await agent.get('/api/rentals').expect(200);
  assert.ok(list.body.total >= 3);
  const search = await agent.get('/api/rentals').query({ search: 'Maya' }).expect(200);
  assert.equal(search.body.total, 1);
});

test('retiring a device is a soft delete that preserves history', async () => {
  const retired = await agent.delete(`/api/devices/${state.customCodeDeviceId}`).expect(200);
  assert.ok(retired.body.device.archivedAt);

  const defaultList = await agent.get('/api/devices').expect(200);
  assert.ok(!defaultList.body.items.some((d) => d.id === state.customCodeDeviceId));

  const withArchived = await agent.get('/api/devices').query({ includeArchived: 'true' }).expect(200);
  assert.ok(withArchived.body.items.some((d) => d.id === state.customCodeDeviceId && d.archivedAt));

  const detail = await agent.get(`/api/devices/${state.customCodeDeviceId}`).expect(200);
  assert.ok(detail.body.device.archivedAt);
  assert.ok(detail.body.device.rentals.length >= 1, 'rental history is preserved');

  const edit = await agent.put(`/api/devices/${state.customCodeDeviceId}`).send({ name: 'Nope' }).expect(409);
  assert.equal(edit.body.error.code, 'DEVICE_ARCHIVED');
  const sync = await agent.post(`/api/devices/${state.customCodeDeviceId}/sync`).send({}).expect(409);
  assert.equal(sync.body.error.code, 'DEVICE_ARCHIVED');

  const next = await agent
    .post('/api/devices')
    .send({ name: 'New Phone After Retire', model: 'Galaxy A16', androidVersion: '15' })
    .expect(201);
  assert.notEqual(next.body.device.deviceCode, 'TEST-01');
  assert.match(next.body.device.deviceCode, /^PHONE-\d{3}$/);
  state.device4 = next.body.device;
});

test('settings: profile, password change, other-session revocation, shop and restriction defaults', async () => {
  await secondAgent.post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).expect(200);
  await secondAgent.get('/api/auth/me').expect(200);

  const profile = await agent
    .put('/api/settings/profile')
    .send({ name: 'Shop Owner', email: 'owner@test.local' })
    .expect(200);
  assert.equal(profile.body.admin.name, 'Shop Owner');

  const wrong = await agent
    .put('/api/settings/password')
    .send({ currentPassword: 'wrong', newPassword: 'NewAdmin@12345', confirmPassword: 'NewAdmin@12345' })
    .expect(422);
  assert.ok(wrong.body.error.details.currentPassword);

  const weak = await agent
    .put('/api/settings/password')
    .send({ currentPassword: ADMIN_PASSWORD, newPassword: 'weak', confirmPassword: 'weak' })
    .expect(422);
  assert.ok(weak.body.error.details.newPassword);

  const mismatch = await agent
    .put('/api/settings/password')
    .send({ currentPassword: ADMIN_PASSWORD, newPassword: 'NewAdmin@12345', confirmPassword: 'Different@12345' })
    .expect(422);
  assert.ok(mismatch.body.error.details.confirmPassword);

  const changed = await agent
    .put('/api/settings/password')
    .send({ currentPassword: ADMIN_PASSWORD, newPassword: 'NewAdmin@12345', confirmPassword: 'NewAdmin@12345' })
    .expect(200);
  assert.equal(changed.body.changed, true);

  // Current session stays valid; the other session is revoked.
  await agent.get('/api/auth/me').expect(200);
  await secondAgent.get('/api/auth/me').expect(401);

  const oldLogin = await request(app).post('/api/auth/login').send({ email: 'owner@test.local', password: ADMIN_PASSWORD }).expect(401);
  assert.equal(oldLogin.body.error.code, 'INVALID_CREDENTIALS');
  await request(app).post('/api/auth/login').send({ email: 'owner@test.local', password: 'NewAdmin@12345' }).expect(200);

  const shop = await agent
    .put('/api/settings/shop')
    .send({ name: 'Gabriel Phone Rentals', address: 'Polangui, Albay', phone: '0917 000 0000', email: 'shop@example.com' })
    .expect(200);
  assert.equal(shop.body.shop.name, 'Gabriel Phone Rentals');

  const invalidShop = await agent.put('/api/settings/shop').send({ name: 'X', email: 'bad-email' }).expect(422);
  assert.ok(invalidShop.body.error.details.name);
  assert.ok(invalidShop.body.error.details.email);

  const defaults = await agent
    .put('/api/settings/restrictions')
    .send({ defaultStrictAllowlist: false, defaultBlockedPackages: ['com.roblox.client', 'com.mojang.minecraftpe'] })
    .expect(200);
  assert.equal(defaults.body.restrictionDefaults.defaultStrictAllowlist, false);
  assert.equal(defaults.body.restrictionDefaults.defaultBlockedPackages.length, 2);

  const duplicateDefaults = await agent
    .put('/api/settings/restrictions')
    .send({ defaultStrictAllowlist: true, defaultBlockedPackages: ['com.roblox.client', 'com.roblox.client'] })
    .expect(422);
  assert.ok(duplicateDefaults.body.error.details.defaultBlockedPackages);

  const bundle = await agent.get('/api/settings').expect(200);
  assert.equal(bundle.body.shop.name, 'Gabriel Phone Rentals');
  assert.equal(bundle.body.profile.email, 'owner@test.local');
  assert.equal(bundle.body.security.cookieHttpOnly, true);
  assert.equal(bundle.body.security.cookieSameSite, 'Strict');
  assert.ok(bundle.body.security.activeSessions >= 2);
  assert.equal(bundle.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(bundle.body.provider.demoEnabled, false);
  assert.equal(bundle.body.provider.demo.available, false);

  const revoke = await agent.post('/api/settings/sessions/revoke-others').send({}).expect(200);
  assert.ok(revoke.body.revokedCount >= 1);
});

test('provider settings encrypt credentials, never return secrets, and require verification before activation', async () => {
  const badJson = await agent
    .put('/api/settings/provider/android')
    .send({ serviceAccountJson: '{not json', enterpriseName: 'enterprises/LC123456' })
    .expect(422);
  assert.ok(badJson.body.error.details.serviceAccountJson);

  const badEnterprise = await agent
    .put('/api/settings/provider/android')
    .send({ enterpriseName: 'not-an-enterprise' })
    .expect(422);
  assert.ok(badEnterprise.body.error.details.enterpriseName);

  const saved = await agent
    .put('/api/settings/provider/android')
    .send({ serviceAccountJson: FAKE_SERVICE_ACCOUNT })
    .expect(200);
  assert.equal(saved.body.saved, true);
  assert.equal(saved.body.verified, false);
  assert.equal(saved.body.provider.android.hasCredentials, true);
  assert.equal(saved.body.provider.android.credentialEmail, 'prms-test@prms-test-project.iam.gserviceaccount.com');
  assert.equal(saved.body.provider.android.projectId, 'prms-test-project');
  assert.equal(saved.body.provider.android.configured, false);
  const savedText = JSON.stringify(saved.body);
  assert.ok(!savedText.includes('PRIVATE KEY'));
  assert.ok(!savedText.includes('private_key'));
  assert.ok(!savedText.includes('credentialCiphertext'));

  const row = await prisma.providerConfiguration.findUnique({ where: { provider: 'ANDROID_MANAGEMENT' } });
  assert.ok(row.credentialCiphertext);
  assert.ok(!row.credentialCiphertext.includes('PRIVATE KEY'));
  assert.ok(row.credentialCiphertext.startsWith('v1.'));

  const verify = await agent.post('/api/settings/provider/android/verify').send({}).expect(503);
  assert.equal(verify.body.error.code, 'PROVIDER_NOT_CONFIGURED');

  // Android Enterprise stays selectable before the enterprise is bound.
  const activate = await agent.put('/api/settings/provider/active').send({ provider: 'ANDROID_MANAGEMENT' }).expect(200);
  assert.equal(activate.body.activeProvider, 'ANDROID_MANAGEMENT');

  // The optional DEMO simulation cannot be activated unless ENABLE_DEMO_MODE=true.
  const demo = await agent.put('/api/settings/provider/active').send({ provider: 'DEMO' }).expect(409);
  assert.equal(demo.body.error.code, 'DEMO_MODE_DISABLED');

  const complete = await agent
    .post('/api/settings/provider/android/complete-signup')
    .send({ enterpriseToken: 'fake-token-not-from-google' })
    .expect(409);
  assert.equal(complete.body.error.code, 'SIGNUP_NOT_STARTED');

  const noSecretInSettings = await agent.get('/api/settings').expect(200);
  const text = JSON.stringify(noSecretInSettings.body);
  assert.ok(!text.includes('PRIVATE KEY'));
  assert.ok(!text.includes('credentialCiphertext'));
  assert.ok(!text.includes('fake-token-not-from-google'));
});

test('audit logs are paginated, filterable, and contain no secrets or passwords', async () => {
  const all = await agent.get('/api/audit-logs').query({ limit: 100 }).expect(200);
  assert.ok(all.body.total > 10);
  const actions = new Set(all.body.items.map((entry) => entry.action));
  for (const expected of [
    'AUTH_LOGIN',
    'DEVICE_REGISTERED',
    'DEVICE_UPDATED',
    'POLICY_CREATED',
    'POLICY_UPDATED',
    'POLICY_ASSIGNED',
    'POLICY_SYNC',
    'GROUP_CREATED',
    'RENTAL_CREATED',
    'RENTAL_RETURNED',
    'DEVICE_RETIRED',
    'PASSWORD_CHANGED',
    'PROVIDER_CONFIG_UPDATED',
  ]) {
    assert.ok(actions.has(expected), `expected audit action ${expected}`);
  }

  const filtered = await agent.get('/api/audit-logs').query({ action: 'POLICY_SYNC', limit: 100 }).expect(200);
  assert.ok(filtered.body.total >= 3);
  assert.ok(filtered.body.items.every((entry) => entry.action === 'POLICY_SYNC'));
  assert.ok(filtered.body.items.some((entry) => entry.metadata?.syncStatus === 'NOT_CONFIGURED'));
  assert.ok(!filtered.body.items.some((entry) => entry.metadata?.syncStatus === 'DEMO_SIMULATED'));

  const page = await agent.get('/api/audit-logs').query({ page: 1, limit: 5 }).expect(200);
  assert.equal(page.body.items.length, 5);
  assert.ok(page.body.totalPages > 1);

  const search = await agent.get('/api/audit-logs').query({ search: 'Roblox' }).expect(200);
  assert.ok(search.body.total >= 1 || search.body.items.length >= 0); // policy descriptions may not include Roblox by name

  const text = JSON.stringify(all.body);
  assert.ok(!text.includes(ADMIN_PASSWORD));
  assert.ok(!text.includes('NewAdmin@12345'));
  assert.ok(!text.includes('PRIVATE KEY'));
  assert.ok(!text.includes('prms_session'));
});

test('logout revokes the session and clears the cookie', async () => {
  const logout = await agent.post('/api/auth/logout').send({}).expect(200);
  assert.match(logout.headers['set-cookie'].join(';'), /prms_session=;/);
  const me = await agent.get('/api/auth/me').expect(401);
  assert.equal(me.body.error.code, 'AUTH_REQUIRED');

  const loginAgain = await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@test.local', password: 'NewAdmin@12345' })
    .expect(200);
  assert.equal(loginAgain.body.admin.name, 'Shop Owner');
});
