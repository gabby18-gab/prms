import http from 'node:http';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';

/**
 * End-to-end test of the REAL Android Enterprise flow against a local mock of
 * Google's Android Management API. It exercises the same HTTP endpoints, Prisma
 * models, provider adapter and sync logic that talk to Google in production,
 * proving that the non-demo path works: sign-up -> enterprise binding ->
 * enrollment token/QR -> phone enrollment -> policy publish -> confirmation.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const TEST_DB = process.env.TEST_DATABASE_URL || 'postgresql://postgres@127.0.0.1:5432/prms_test?schema=public';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = TEST_DB;
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.SEED_DEMO_DATA = 'false';
delete process.env.ENABLE_DEMO_MODE;
process.env.COOKIE_SECURE = 'false';

execFileSync(process.execPath, [path.join(serverRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: serverRoot,
  env: { ...process.env, DATABASE_URL: TEST_DB },
  stdio: 'pipe',
});

const ACCESS_TOKEN = 'mock-access-token';
const ENTERPRISE = 'enterprises/LC00MOCK1';

/** In-memory stand-in for the Android Management API v1. */
const mock = {
  server: null,
  baseUrl: null,
  requests: [],
  signupUrls: new Map(),
  tokens: [],
  policies: new Map(),
  devices: new Map(),
  policyVersionCounter: 0,
  deviceCounter: 0,
  tokenCounter: 0,
  failNext: null,
  lastEnrollmentTokenBody: null,
  enrollPhone({ additionalData, model = 'Mock Pixel 8', serialNumber = 'MOCK-SN-1' }) {
    this.deviceCounter += 1;
    const id = `dev-${this.deviceCounter}`;
    const now = new Date().toISOString();
    const device = {
      name: `${ENTERPRISE}/devices/${id}`,
      state: 'ACTIVE',
      enrollmentTokenData: additionalData,
      policyCompliant: true,
      appliedPolicyName: '',
      appliedPolicyVersion: undefined,
      hardwareInfo: { model, serialNumber },
      softwareInfo: { androidVersion: '15' },
      lastStatusReportTime: now,
      lastPolicySyncTime: now,
    };
    this.devices.set(device.name, device);
    return device;
  },
  phoneAppliesPolicy(deviceName) {
    const device = this.devices.get(deviceName);
    assert.ok(device, `unknown mock device ${deviceName}`);
    const policy = this.policies.get(device.policyName);
    assert.ok(policy, `device ${deviceName} has no policy assigned (${device.policyName})`);
    const now = new Date().toISOString();
    device.appliedPolicyName = policy.name;
    device.appliedPolicyVersion = policy.version;
    device.lastPolicySyncTime = now;
    device.lastStatusReportTime = now;
    return { policyName: policy.name, version: policy.version };
  },
};

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return null;
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
}

async function handleMockRequest(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;
  const body = await readBody(req);
  mock.requests.push({ method: req.method, path: pathname, query: Object.fromEntries(url.searchParams), body });

  if (req.headers.authorization !== `Bearer ${ACCESS_TOKEN}`) {
    return sendJson(res, 401, { error: { code: 401, status: 'UNAUTHENTICATED', message: 'Invalid Credentials' } });
  }
  if (mock.failNext) {
    const failure = mock.failNext;
    mock.failNext = null;
    return sendJson(res, failure.status, { error: { code: failure.status, status: failure.statusName || 'INTERNAL', message: failure.message } });
  }

  // POST /v1/signupUrls
  if (req.method === 'POST' && pathname === '/v1/signupUrls') {
    if (!url.searchParams.get('projectId') || !url.searchParams.get('callbackUrl')) {
      return sendJson(res, 400, { error: { code: 400, message: 'projectId and callbackUrl are required' } });
    }
    const name = `signupUrls/mock-${mock.signupUrls.size + 1}`;
    mock.signupUrls.set(name, { projectId: url.searchParams.get('projectId'), callbackUrl: url.searchParams.get('callbackUrl') });
    return sendJson(res, 200, { name, url: `https://mock-google.test/signup?name=${encodeURIComponent(name)}` });
  }

  // POST /v1/enterprises?projectId&signupUrlName&enterpriseToken
  if (req.method === 'POST' && pathname === '/v1/enterprises') {
    const token = url.searchParams.get('enterpriseToken');
    if (token !== 'mock-enterprise-token') {
      return sendJson(res, 400, { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Invalid enterprise token.' } });
    }
    if (!mock.signupUrls.has(url.searchParams.get('signupUrlName'))) {
      return sendJson(res, 404, { error: { code: 404, message: 'Unknown signupUrlName' } });
    }
    return sendJson(res, 200, { name: ENTERPRISE, enterpriseDisplayName: body?.enterpriseDisplayName || 'Mock Shop' });
  }

  // GET /v1/enterprises/LC00MOCK1
  if (req.method === 'GET' && pathname === `/v1/${ENTERPRISE}`) {
    return sendJson(res, 200, { name: ENTERPRISE, enterpriseDisplayName: 'Mock Shop' });
  }

  // POST /v1/enterprises/LC00MOCK1/enrollmentTokens
  if (req.method === 'POST' && pathname === `/v1/${ENTERPRISE}/enrollmentTokens`) {
    mock.lastEnrollmentTokenBody = body;
    if (!['PERSONAL_USAGE_ALLOWED', 'PERSONAL_USAGE_DISALLOWED'].includes(body?.allowPersonalUsage)) {
      return sendJson(res, 400, {
        error: { code: 400, status: 'INVALID_ARGUMENT', message: `Invalid allowPersonalUsage: ${body?.allowPersonalUsage}` },
      });
    }
    if (!body?.additionalData) {
      return sendJson(res, 400, { error: { code: 400, message: 'additionalData is required' } });
    }
    mock.tokenCounter += 1;
    const token = {
      name: `${ENTERPRISE}/enrollmentTokens/tok-${mock.tokenCounter}`,
      value: `mock-enrollment-value-${mock.tokenCounter}`,
      duration: body.duration || '3600s',
      oneTimeOnly: Boolean(body.oneTimeOnly),
      additionalData: body.additionalData,
      policyName: body.policyName || null,
      expirationTimestamp: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      qrCode: JSON.stringify({
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME':
          'com.google.android.apps.work.clouddpc/.receivers.CloudDeviceAdminReceiver',
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM': 'mock-checksum',
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION':
          'https://play.google.com/managed/downloadManagingApp?identifier=setup',
        'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': {
          'com.google.android.apps.work.clouddpc.EXTRA_ENROLLMENT_TOKEN': `mock-enrollment-value-${mock.tokenCounter}`,
        },
      }),
    };
    mock.tokens.push(token);
    return sendJson(res, 200, token);
  }

  // GET /v1/enterprises/LC00MOCK1/devices
  if (req.method === 'GET' && pathname === `/v1/${ENTERPRISE}/devices`) {
    return sendJson(res, 200, { devices: [...mock.devices.values()] });
  }

  // GET / PATCH /v1/enterprises/LC00MOCK1/policies/:id
  const policyMatch = new RegExp(`^/v1/${ENTERPRISE}/policies/([A-Za-z0-9_-]+)$`).exec(pathname);
  if (req.method === 'GET' && policyMatch) {
    const existing = mock.policies.get(`${ENTERPRISE}/policies/${policyMatch[1]}`);
    if (!existing) return sendJson(res, 404, { error: { code: 404, status: 'NOT_FOUND', message: 'Policy not found.' } });
    return sendJson(res, 200, existing);
  }
  if (req.method === 'PATCH' && policyMatch) {
    const id = policyMatch[1];
    const policyName = `${ENTERPRISE}/policies/${id}`;
    const existing = mock.policies.get(policyName);
    const next = {
      name: policyName,
      applications: body?.applications ?? existing?.applications ?? [],
      playStoreMode: body?.playStoreMode ?? existing?.playStoreMode ?? 'BLACKLIST',
      advancedSecurityOverrides: body?.advancedSecurityOverrides ?? existing?.advancedSecurityOverrides,
    };
    // Like Google, only bump the policy version when the policy actually changes.
    const unchanged =
      existing && JSON.stringify({ ...existing, version: undefined }) === JSON.stringify({ ...next, version: undefined });
    if (unchanged) return sendJson(res, 200, existing);
    // Google versions each policy independently: the first version of any new policy is 1.
    const policy = { ...next, version: existing ? String(Number(existing.version || 0) + 1) : '1' };
    mock.policies.set(policyName, policy);
    return sendJson(res, 200, policy);
  }

  // GET / PATCH /v1/enterprises/LC00MOCK1/devices/:id
  const deviceMatch = new RegExp(`^/v1/${ENTERPRISE}/devices/([A-Za-z0-9_-]+)$`).exec(pathname);
  if (deviceMatch) {
    const name = `${ENTERPRISE}/devices/${deviceMatch[1]}`;
    const device = mock.devices.get(name);
    if (!device) return sendJson(res, 404, { error: { code: 404, status: 'NOT_FOUND', message: 'Device not found' } });
    if (req.method === 'GET') return sendJson(res, 200, device);
    if (req.method === 'PATCH') {
      assert.equal(url.searchParams.get('updateMask'), 'policyName');
      device.policyName = body.policyName;
      return sendJson(res, 200, device);
    }
  }

  return sendJson(res, 404, { error: { code: 404, status: 'NOT_FOUND', message: `No mock route for ${req.method} ${pathname}` } });
}

const { createApp } = await import('../src/app.js');
const { prisma } = await import('../src/lib/prisma.js');
const { androidProvider } = await import('../src/services/deviceManagement/index.js');

const ADMIN_EMAIL = 'owner@prms.local';
const ADMIN_PASSWORD = 'RealFlow@12345!';
const app = createApp();
const agent = request.agent(app);
const state = {};

const FAKE_SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'prms-real-project',
  private_key_id: 'test-key-id',
  private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----\n',
  client_email: 'prms-real@prms-real-project.iam.gserviceaccount.com',
  client_id: '123456789012345678901',
});

before(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admins, sessions, devices, device_groups, device_group_members, applications, app_policies, policy_applications, device_policies, rentals, audit_logs, provider_configurations, settings CASCADE',
  );
  await prisma.admin.create({
    data: { name: 'Real Owner', email: ADMIN_EMAIL, passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10), role: 'ADMIN' },
  });

  mock.server = http.createServer((req, res) => {
    handleMockRequest(req, res).catch((error) => sendJson(res, 500, { error: { code: 500, message: error.message } }));
  });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  mock.baseUrl = `http://127.0.0.1:${mock.server.address().port}/v1`;
  process.env.ANDROID_MANAGEMENT_API_BASE = mock.baseUrl;
  // Avoid signing a real Google JWT in tests; every mock call still requires a bearer token.
  androidProvider.accessTokenProvider = async () => ACCESS_TOKEN;
});

after(async () => {
  androidProvider.accessTokenProvider = null;
  delete process.env.ANDROID_MANAGEMENT_API_BASE;
  await new Promise((resolve) => mock.server.close(resolve));
  await prisma.$disconnect();
});

test('starts in real Android Enterprise mode and reports NOT_CONFIGURED until Google is connected', async () => {
  const login = await agent.post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).expect(200);
  assert.equal(login.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(login.body.provider.isDemo, false);
  assert.equal(login.body.provider.androidConfigured, false);

  const dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(dash.body.provider.isDemo, false);
  assert.equal(dash.body.stats.totalDevices, 0);
  assert.equal(dash.body.stats.demoSimulatedPolicies, 0);

  const settings = await agent.get('/api/settings').expect(200);
  assert.equal(settings.body.provider.activeProvider, 'ANDROID_MANAGEMENT');
  assert.equal(settings.body.provider.demo.available, false);
  assert.deepEqual(settings.body.provider.providers.map((p) => p.key), ['ANDROID_MANAGEMENT']);
  assert.equal(settings.body.provider.android.configured, false);
  assert.match(settings.body.provider.android.callbackUrlSuggestion, /^http:\/\/127\.0\.0\.1:\d+\/settings$/);
});

test('connects Android Enterprise: save service account, Google sign-up, bind enterprise, verify', async () => {
  const saved = await agent
    .put('/api/settings/provider/android')
    .send({ serviceAccountJson: FAKE_SERVICE_ACCOUNT })
    .expect(200);
  assert.equal(saved.body.saved, true);
  assert.equal(saved.body.verified, false);
  assert.equal(saved.body.provider.android.hasCredentials, true);
  assert.equal(saved.body.provider.android.projectId, 'prms-real-project');
  assert.equal(saved.body.provider.android.configured, false);
  assert.equal(saved.body.provider.android.lastError, null);
  assert.ok(!JSON.stringify(saved.body).includes('PRIVATE KEY'));

  // Callback suggestion follows the origin the admin is using.
  const withOrigin = await agent.get('/api/settings').set('Host', 'prms.shop.test').expect(200);
  assert.equal(withOrigin.body.provider.android.callbackUrlSuggestion, 'http://prms.shop.test/settings');

  const signup = await agent
    .post('/api/settings/provider/android/signup')
    .send({ callbackUrl: 'https://prms.shop.test/settings' })
    .expect(200);
  assert.equal(signup.body.url, 'https://mock-google.test/signup?name=signupUrls%2Fmock-1');
  assert.equal(signup.body.callbackUrl, 'https://prms.shop.test/settings');
  assert.equal(signup.body.signupUrlName, 'signupUrls/mock-1');
  assert.equal(signup.body.provider.android.configured, false);
  const signupCall = mock.requests.find((r) => r.path === '/v1/signupUrls');
  assert.equal(signupCall.query.projectId, 'prms-real-project');
  assert.equal(signupCall.query.callbackUrl, 'https://prms.shop.test/settings');

  const wrongToken = await agent
    .post('/api/settings/provider/android/complete-signup')
    .send({ enterpriseToken: 'not-the-token' })
    .expect(502);
  assert.equal(wrongToken.body.error.code, 'PROVIDER_API_ERROR');
  assert.match(wrongToken.body.error.message, /Invalid enterprise token/);

  const completed = await agent
    .post('/api/settings/provider/android/complete-signup')
    .send({ enterpriseToken: 'mock-enterprise-token', enterpriseDisplayName: 'Gabriel Phone Rentals' })
    .expect(200);
  assert.equal(completed.body.enterpriseName, ENTERPRISE);
  assert.equal(completed.body.provider.android.configured, true);
  assert.equal(completed.body.provider.android.enterpriseName, ENTERPRISE);
  assert.equal(completed.body.provider.android.pendingSignup, null);
  assert.ok(completed.body.provider.android.lastVerifiedAt);

  const enterpriseCall = mock.requests.filter((r) => r.method === 'POST' && r.path === '/v1/enterprises').at(-1);
  assert.equal(enterpriseCall.body.enterpriseDisplayName, 'Gabriel Phone Rentals');
  assert.equal(enterpriseCall.query.signupUrlName, 'signupUrls/mock-1');
  assert.equal(enterpriseCall.query.projectId, 'prms-real-project');

  const verify = await agent.post('/api/settings/provider/android/verify').send({}).expect(200);
  assert.equal(verify.body.verification.enterpriseName, ENTERPRISE);
  assert.equal(verify.body.verification.ok, true);
  assert.equal(verify.body.provider.android.configured, true);
});

test('registers a real device, creates an enrollment QR token, and matches the enrolled phone', async () => {
  const created = await agent
    .post('/api/devices')
    .send({ name: 'Counter 1', model: 'Google Pixel 8', androidVersion: '15', serialNumber: 'REAL-SN-0001' })
    .expect(201);
  assert.equal(created.body.device.deviceCode, 'PHONE-001');
  assert.equal(created.body.device.managementProvider, 'ANDROID_MANAGEMENT');
  assert.equal(created.body.device.enrollmentStatus, 'NOT_ENROLLED');
  state.device = created.body.device;

  const notYet = await agent.get(`/api/devices/${state.device.id}/status`).expect(409);
  assert.equal(notYet.body.error.code, 'NOT_ENROLLED');

  const enrollment = await agent.post(`/api/devices/${state.device.id}/enrollment`).send({}).expect(201);
  assert.equal(enrollment.body.simulated, false);
  assert.equal(enrollment.body.enrolled, false);
  assert.equal(enrollment.body.tokenName, `${ENTERPRISE}/enrollmentTokens/tok-1`);
  assert.equal(enrollment.body.device.enrollmentStatus, 'PENDING');
  // Default mode is a work profile: enrolls from the Android Device Policy app on an
  // already-set-up phone without a factory reset, so Google must allow personal usage.
  assert.equal(enrollment.body.enrollmentMode, 'WORK_PROFILE');
  assert.equal(enrollment.body.tokenValue, 'mock-enrollment-value-1');
  assert.equal(
    enrollment.body.enrollmentLink,
    'https://enterprise.google.com/android/enroll?et=mock-enrollment-value-1',
  );
  assert.match(enrollment.body.message, /No factory reset needed/i);
  const qr = JSON.parse(enrollment.body.qrCode);
  assert.ok(qr['android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME']);
  // One-time work-profile token request (enum value verified against Google's discovery document).
  assert.equal(mock.lastEnrollmentTokenBody.allowPersonalUsage, 'PERSONAL_USAGE_ALLOWED');
  // Work-profile codes can be retried for 24 hours after a failed attempt.
  assert.equal(mock.lastEnrollmentTokenBody.oneTimeOnly, false);
  assert.equal(mock.lastEnrollmentTokenBody.duration, '86400s');
  assert.equal(mock.lastEnrollmentTokenBody.additionalData, state.device.id);
  // A fresh enterprise has no policies/default, so the token must name a real policy.
  assert.equal(mock.lastEnrollmentTokenBody.policyName, `${ENTERPRISE}/policies/default`);
  assert.ok(mock.policies.has(`${ENTERPRISE}/policies/default`));
  const tokenCall = mock.requests.find((r) => r.path === `/v1/${ENTERPRISE}/enrollmentTokens`);
  assert.ok(tokenCall);

  const detailWithQr = await agent.get(`/api/devices/${state.device.id}`).expect(200);
  assert.equal(detailWithQr.body.device.enrollmentStatus, 'PENDING');
  assert.equal(detailWithQr.body.device.enrollmentQrData, enrollment.body.qrCode);
  assert.equal(detailWithQr.body.device.enrollmentTokenValue, 'mock-enrollment-value-1');
  assert.equal(detailWithQr.body.device.enrollmentMode, 'WORK_PROFILE');
  assert.equal(typeof detailWithQr.body.device.enrollmentTokenExpiresAt, 'string');

  // Phone is still unprovisioned: no fake enrollment.
  const stillWaiting = await agent.post(`/api/devices/${state.device.id}/enrollment/refresh`).send({}).expect(200);
  assert.equal(stillWaiting.body.found, false);
  assert.equal(stillWaiting.body.simulated, false);
  assert.equal(stillWaiting.body.enrollmentStatus, 'PENDING');

  // The physical phone completes QR provisioning and reports as ACTIVE with the token's additionalData.
  const remote = mock.enrollPhone({ additionalData: state.device.id });
  state.remoteDeviceName = remote.name;

  const matched = await agent.post(`/api/devices/${state.device.id}/enrollment/refresh`).send({}).expect(200);
  assert.equal(matched.body.found, true);
  assert.equal(matched.body.simulated, false);
  assert.equal(matched.body.enrollmentStatus, 'ENROLLED');
  assert.equal(matched.body.connectionStatus, 'ONLINE');
  assert.equal(matched.body.device.providerDeviceName, remote.name);
  assert.equal(matched.body.device.enrollmentStatus, 'ENROLLED');
  assert.equal(matched.body.device.connectionStatus, 'ONLINE');
  assert.equal(matched.body.device.model, 'Mock Pixel 8');
  assert.equal(matched.body.device.androidVersion, '15');
  assert.equal(matched.body.device.enrollmentQrData, undefined);
  assert.equal(matched.body.device.enrollmentTokenValue, undefined);
  assert.equal(matched.body.device.enrollmentTokenName, null);

  const status = await agent.get(`/api/devices/${state.device.id}/status`).expect(200);
  assert.equal(status.body.status.simulated, false);
  assert.equal(status.body.status.connectionStatus, 'ONLINE');
  assert.equal(status.body.status.enrollmentStatus, 'ENROLLED');

  const dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.totalDevices, 1);
  assert.equal(dash.body.stats.enrolledDevices, 1);
  assert.equal(dash.body.stats.onlineDevices, 1);
});

test('publishes a real Android policy, reports PENDING until the phone confirms, then SYNCED', async () => {
  const policyRes = await agent
    .post('/api/policies')
    .send({
      name: 'NO GAMES',
      description: 'Block games, allow essentials',
      strictAllowlist: true,
      applications: [
        { packageName: 'com.roblox.client', appName: 'Roblox', access: 'BLOCKED' },
        { packageName: 'com.mojang.minecraftpe', appName: 'Minecraft', access: 'BLOCKED' },
        {
          packageName: 'com.android.chrome',
          appName: 'Chrome',
          access: 'ALLOWED',
          managedConfiguration: { IncognitoModeAvailability: 1 },
        },
        { packageName: 'com.google.android.apps.maps', appName: 'Google Maps', access: 'ALLOWED' },
      ],
    })
    .expect(201);
  state.policy = policyRes.body.policy;
  const policyName = `${ENTERPRISE}/policies/${state.policy.id}`;

  const assigned = await agent
    .post(`/api/policies/${state.policy.id}/assign`)
    .send({ deviceIds: [state.device.id], groupIds: [], syncNow: false })
    .expect(200);
  assert.equal(assigned.body.assignment.deviceIds[0], state.device.id);
  assert.equal(assigned.body.assignment.syncResults.length, 0);

  let detail = await agent.get(`/api/devices/${state.device.id}`).expect(200);
  assert.equal(detail.body.device.policy.assignment.syncStatus, 'PENDING');
  assert.equal(detail.body.device.policy.assignment.providerPolicyName, null);

  // First sync: policy is created on Google and assigned to the device, but the
  // phone has not reported it as applied yet -> must stay PENDING.
  const firstSync = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(firstSync.body.result.syncStatus, 'PENDING');
  assert.equal(firstSync.body.result.simulated, false);
  assert.equal(firstSync.body.result.providerPolicyName, policyName);
  assert.equal(firstSync.body.result.providerPolicyVersion, '1');
  assert.equal(firstSync.body.result.appliedVersion, null);
  assert.match(firstSync.body.result.message, /Waiting for the device/);
  assert.equal(firstSync.body.device.policy.assignment.syncStatus, 'PENDING');

  const remotePolicy = mock.policies.get(policyName);
  assert.equal(remotePolicy.playStoreMode, 'WHITELIST');
  assert.equal(remotePolicy.advancedSecurityOverrides.untrustedAppsPolicy, 'DISALLOW_INSTALL');
  const byPackage = Object.fromEntries(remotePolicy.applications.map((a) => [a.packageName, a]));
  assert.equal(byPackage['com.roblox.client'].installType, 'BLOCKED');
  assert.equal(byPackage['com.mojang.minecraftpe'].installType, 'BLOCKED');
  assert.equal(byPackage['com.android.chrome'].installType, 'AVAILABLE');
  assert.deepEqual(byPackage['com.android.chrome'].managedConfiguration, { IncognitoModeAvailability: 1 });
  assert.equal(byPackage['com.google.android.apps.maps'].installType, 'AVAILABLE');
  assert.equal(mock.devices.get(state.remoteDeviceName).policyName, policyName);
  const assignCall = mock.requests.find((r) => r.method === 'PATCH' && r.path === `/v1/${state.remoteDeviceName}`);
  assert.equal(assignCall.query.updateMask, 'policyName');
  assert.equal(assignCall.body.policyName, policyName);

  let dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.pendingPolicyUpdates, 1);
  assert.equal(dash.body.stats.syncedPolicies, 0);

  // Still PENDING while the phone has not fetched the policy yet.
  const stillPending = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(stillPending.body.result.syncStatus, 'PENDING');

  // The phone fetches and applies the policy; the next sync is confirmed by Google.
  const applied = mock.phoneAppliesPolicy(state.remoteDeviceName);
  assert.equal(applied.version, mock.policies.get(policyName).version);
  const confirmed = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(confirmed.body.result.syncStatus, 'SYNCED');
  assert.equal(confirmed.body.result.appliedVersion, 1);
  assert.equal(confirmed.body.result.simulated, false);
  assert.match(confirmed.body.result.message, /confirmed by Android Management API/i);
  assert.equal(confirmed.body.device.policy.assignment.syncStatus, 'SYNCED');
  assert.equal(confirmed.body.device.policy.assignment.appliedVersion, 1);

  dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.syncedPolicies, 1);
  assert.equal(dash.body.stats.pendingPolicyUpdates, 0);
});

test('policy updates bump the version, return to PENDING, and are confirmed via status refresh', async () => {
  const policyName = `${ENTERPRISE}/policies/${state.policy.id}`;
  const updated = await agent
    .put(`/api/policies/${state.policy.id}`)
    .send({
      name: 'NO GAMES',
      description: 'v2 blocks Minecraft too',
      strictAllowlist: false,
      applications: [
        { packageName: 'com.roblox.client', access: 'BLOCKED' },
        { packageName: 'com.mojang.minecraftpe', access: 'BLOCKED' },
      ],
    })
    .expect(200);
  assert.equal(updated.body.policy.version, 2);

  let detail = await agent.get(`/api/devices/${state.device.id}`).expect(200);
  assert.equal(detail.body.device.policy.assignment.syncStatus, 'PENDING');
  assert.equal(detail.body.device.policy.assignment.desiredVersion, 2);
  assert.equal(detail.body.device.policy.assignment.appliedVersion, 1);

  // Non-strict policies map to BLACKLIST + ALLOW_INSTALL_DEVICE_WIDE.
  const synced = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(synced.body.result.syncStatus, 'PENDING');
  assert.equal(synced.body.result.providerPolicyVersion, '2');
  const remotePolicy = mock.policies.get(policyName);
  assert.equal(remotePolicy.playStoreMode, 'BLACKLIST');
  assert.equal(remotePolicy.advancedSecurityOverrides.untrustedAppsPolicy, 'ALLOW_INSTALL_DEVICE_WIDE');
  assert.equal(remotePolicy.applications.length, 2);
  assert.ok(remotePolicy.applications.every((a) => a.installType === 'BLOCKED'));

  // The phone applies version 2; a lighter "check status" refresh confirms it without a new publish.
  mock.phoneAppliesPolicy(state.remoteDeviceName);
  const before = mock.requests.length;
  const refreshed = await agent.get(`/api/devices/${state.device.id}/status`).expect(200);
  assert.equal(refreshed.body.status.connectionStatus, 'ONLINE');
  assert.equal(refreshed.body.status.appliedPolicyVersion, remotePolicy.version);
  const afterRefreshRequests = mock.requests.slice(before);
  assert.ok(afterRefreshRequests.every((r) => r.method === 'GET'), 'status refresh must not publish a policy');

  detail = await agent.get(`/api/devices/${state.device.id}`).expect(200);
  assert.equal(detail.body.device.policy.assignment.syncStatus, 'SYNCED');
  assert.equal(detail.body.device.policy.assignment.appliedVersion, 2);
  assert.equal(detail.body.device.policy.assignment.desiredVersion, 2);

  const dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.syncedPolicies, 1);
  assert.equal(dash.body.stats.pendingPolicyUpdates, 0);
});

test('Google API errors are recorded as FAILED and never as SYNCED, then recover on retry', async () => {
  const updated = await agent
    .put(`/api/policies/${state.policy.id}`)
    .send({
      name: 'NO GAMES',
      description: 'v3 after failure test',
      strictAllowlist: true,
      applications: [{ packageName: 'com.roblox.client', access: 'BLOCKED' }],
    })
    .expect(200);
  assert.equal(updated.body.policy.version, 3);

  mock.failNext = { status: 500, statusName: 'INTERNAL', message: 'Backend Error' };
  const failed = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(failed.body.result.syncStatus, 'FAILED');
  assert.equal(failed.body.result.simulated, false);
  // The last confirmed version stays visible; the failed attempt must not claim version 3.
  assert.equal(failed.body.result.appliedVersion, 2);
  assert.equal(failed.body.result.desiredVersion, 3);
  assert.match(failed.body.result.message, /Android Management API error \(500\): Backend Error/);
  assert.equal(failed.body.device.policy.assignment.syncStatus, 'FAILED');
  assert.match(failed.body.device.failureReason, /Backend Error/);

  let dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.failedPolicyUpdates, 1);
  assert.equal(dash.body.stats.syncedPolicies, 0);
  assert.equal(dash.body.attention[0].id, state.device.id);
  assert.ok(dash.body.attention[0].issues.includes('Policy sync failed'));

  const retry = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(retry.body.result.syncStatus, 'PENDING');
  assert.equal(retry.body.result.providerPolicyVersion, '3');
  assert.equal(retry.body.device.failureReason, null);

  mock.phoneAppliesPolicy(state.remoteDeviceName);
  const confirmed = await agent.post(`/api/devices/${state.device.id}/sync`).send({}).expect(200);
  assert.equal(confirmed.body.result.syncStatus, 'SYNCED');
  assert.equal(confirmed.body.result.appliedVersion, 3);

  dash = await agent.get('/api/dashboard').expect(200);
  assert.equal(dash.body.stats.syncedPolicies, 1);
  assert.equal(dash.body.stats.failedPolicyUpdates, 0);

  const logs = await agent.get('/api/audit-logs').query({ action: 'POLICY_SYNC', limit: 50 }).expect(200);
  const statuses = logs.body.items.map((entry) => entry.metadata?.syncStatus);
  assert.ok(statuses.includes('SYNCED'));
  assert.ok(statuses.includes('FAILED'));
  assert.ok(statuses.includes('PENDING'));
  assert.ok(!statuses.includes('DEMO_SIMULATED'));
});

test('full-management enrollment stays available on request and needs a factory reset', async () => {
  const created = await agent
    .post('/api/devices')
    .send({ name: 'Shop Phone', model: 'Google Pixel 8', androidVersion: '15', serialNumber: 'REAL-SN-0002' })
    .expect(201);
  const deviceId = created.body.device.id;

  const badMode = await agent
    .post(`/api/devices/${deviceId}/enrollment`)
    .send({ mode: 'NOT_A_MODE' })
    .expect(422);
  assert.equal(badMode.body.error.code, 'VALIDATION_ERROR');

  const enrollment = await agent
    .post(`/api/devices/${deviceId}/enrollment`)
    .send({ mode: 'FULLY_MANAGED' })
    .expect(201);
  assert.equal(enrollment.body.enrollmentMode, 'FULLY_MANAGED');
  assert.equal(mock.lastEnrollmentTokenBody.allowPersonalUsage, 'PERSONAL_USAGE_DISALLOWED');
  assert.equal(mock.lastEnrollmentTokenBody.oneTimeOnly, true);
  assert.equal(mock.lastEnrollmentTokenBody.duration, '3600s');
  assert.equal(mock.lastEnrollmentTokenBody.additionalData, deviceId);
  assert.match(enrollment.body.message, /factory-reset/i);
  assert.doesNotMatch(enrollment.body.message, /No factory reset needed/i);

  const detail = await agent.get(`/api/devices/${deviceId}`).expect(200);
  assert.equal(detail.body.device.enrollmentMode, 'FULLY_MANAGED');
  assert.equal(typeof detail.body.device.enrollmentTokenValue, 'string');

  // The QR payload and manual code are one-time secrets: never exposed once the token expires.
  await prisma.device.update({
    where: { id: deviceId },
    data: { enrollmentTokenExpiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await agent.get(`/api/devices/${deviceId}`).expect(200);
  assert.equal(expired.body.device.enrollmentQrData, undefined);
  assert.equal(expired.body.device.enrollmentTokenValue, undefined);
});

test('every provider call used the mock API with a bearer token; no demo rows were created', async () => {
  assert.ok(mock.requests.length >= 8);
  const snapshot = await prisma.device.findMany();
  assert.ok(snapshot.every((device) => device.managementProvider === 'ANDROID_MANAGEMENT'));
  const policies = await prisma.devicePolicy.findMany();
  assert.ok(policies.every((dp) => dp.syncStatus !== 'DEMO_SIMULATED'));
});
