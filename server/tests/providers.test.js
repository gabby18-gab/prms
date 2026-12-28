import { test } from 'node:test';
import assert from 'node:assert/strict';

// Load env without touching the database.
process.env.NODE_ENV = 'test';

const { DemoProvider } = await import('../src/services/deviceManagement/demo.provider.js');
const { AndroidEnterpriseProvider } = await import('../src/services/deviceManagement/androidEnterprise.provider.js');
const { encryptSecret, decryptSecret, hashToken, generateSessionToken } = await import('../src/lib/crypto.js');
const { validateCallbackUrl } = await import('../src/services/providerConfig.service.js');

test('AES-256-GCM credential encryption round-trips and uses a random IV', () => {
  const plaintext = JSON.stringify({ type: 'service_account', private_key: 'secret' });
  const first = encryptSecret(plaintext);
  const second = encryptSecret(plaintext);
  assert.notEqual(first, second);
  assert.ok(first.startsWith('v1.'));
  assert.ok(!first.includes('secret'));
  assert.equal(decryptSecret(first), plaintext);
  assert.equal(decryptSecret(second), plaintext);
});

test('session tokens are random and stored only as SHA-256 hashes', () => {
  const tokenA = generateSessionToken();
  const tokenB = generateSessionToken();
  assert.notEqual(tokenA, tokenB);
  assert.equal(tokenA.length, 64);
  assert.equal(hashToken(tokenA).length, 64);
  assert.notEqual(hashToken(tokenA), tokenA);
});

test('Demo provider reports DEMO_SIMULATED and never claims real device control', async () => {
  const provider = new DemoProvider();
  assert.equal(provider.isDemo, true);
  assert.equal(provider.isConfigured({}), true);
  const device = { id: 'd1', managementProvider: 'DEMO', enrollmentStatus: 'NOT_ENROLLED' };
  const result = await provider.syncPolicy(device, { desiredVersion: 3, policyId: 'p1' });
  assert.equal(result.syncStatus, 'DEMO_SIMULATED');
  assert.notEqual(result.syncStatus, 'SYNCED');
  assert.match(result.message, /DEMO ONLY/);

  const realDevice = { id: 'd2', managementProvider: 'ANDROID_MANAGEMENT' };
  await assert.rejects(() => provider.syncPolicy(realDevice, { desiredVersion: 1, policyId: 'p1' }), /not registered with the demo provider/i);
});

test('Android provider requires credentials and enterprise binding', () => {
  const provider = new AndroidEnterpriseProvider();
  assert.equal(provider.isDemo, false);
  assert.equal(provider.isConfigured({}), false);
  assert.equal(provider.isConfigured({ enterpriseName: 'enterprises/LC123' }), false);
  assert.equal(
    provider.isConfigured({
      enterpriseName: 'enterprises/LC123',
      serviceAccount: { client_email: 'x@y.iam.gserviceaccount.com', private_key: 'key' },
    }),
    true,
  );
});

test('Android provider refuses to sync before configuration or enrollment', async () => {
  const provider = new AndroidEnterpriseProvider();
  const amDevice = { id: 'd1', managementProvider: 'ANDROID_MANAGEMENT', providerDeviceName: null };
  const policy = { id: 'p1', strictAllowlist: true, applications: [] };

  await assert.rejects(() => provider.syncPolicy(amDevice, { desiredVersion: 1 }, policy, {}), /not configured|credentials/i);
  await assert.rejects(
    () =>
      provider.syncPolicy(amDevice, { desiredVersion: 1 }, policy, {
        enterpriseName: 'enterprises/LC123',
        serviceAccount: { client_email: 'x@y.iam.gserviceaccount.com', private_key: 'not-used-before-enrollment-check' },
      }),
    /not enrolled/i,
  );
});

test('Android provider rejects devices belonging to the demo provider', async () => {
  const provider = new AndroidEnterpriseProvider();
  await assert.rejects(
    () => provider.syncPolicy({ id: 'd', managementProvider: 'DEMO' }, {}, {}, {}),
    /not registered with the Android Enterprise provider/i,
  );
});

test('sign-up callback URL must be HTTPS or localhost HTTP', () => {
  assert.equal(validateCallbackUrl('https://prms.example.com/settings'), 'https://prms.example.com/settings');
  assert.equal(validateCallbackUrl('http://localhost:5173/settings'), 'http://localhost:5173/settings');
  assert.throws(() => validateCallbackUrl('http://prms.example.com/settings'), /HTTPS/);
  assert.throws(() => validateCallbackUrl('ftp://localhost/settings'), /HTTPS/);
  assert.throws(() => validateCallbackUrl('not a url'), /valid URL/);
});
