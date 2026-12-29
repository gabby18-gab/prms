import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { AppError, ProviderNotConfiguredError, ValidationError } from '../lib/errors.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import { androidProvider, demoProvider, listProviders } from './deviceManagement/index.js';

const ACTIVE_PROVIDER_KEY = 'device_provider';
const ANDROID_KEY = 'ANDROID_MANAGEMENT';
const ENTERPRISE_RE = /^enterprises\/[A-Za-z0-9]+$/;

function normalizeProvider(value) {
  const upper = String(value || '').toUpperCase();
  if (upper === 'DEMO') {
    if (!env.enableDemoMode) {
      throw new AppError(
        409,
        'DEMO_MODE_DISABLED',
        'Demo mode is disabled on this server. PRMS manages real phones through Android Enterprise.',
      );
    }
    return 'DEMO';
  }
  if (upper !== ANDROID_KEY) {
    throw new ValidationError('Unsupported device management provider.', {
      provider: 'Must be ANDROID_MANAGEMENT.',
    });
  }
  return upper;
}

function fallbackProvider() {
  return env.enableDemoMode && env.defaultDeviceProvider === 'DEMO' ? 'DEMO' : ANDROID_KEY;
}

export function validateCallbackUrl(value) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError('Callback URL is not a valid URL.', { callbackUrl: 'Enter a valid URL.' });
  }
  const isLocalhost = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(isLocalhost && url.protocol === 'http:')) {
    throw new ValidationError('Callback URL must use HTTPS (HTTP is allowed only for localhost).', {
      callbackUrl: 'Use an HTTPS URL, or http://localhost for local testing.',
    });
  }
  if (url.username || url.password) {
    throw new ValidationError('Callback URL must not contain credentials.', {
      callbackUrl: 'Remove embedded credentials from the URL.',
    });
  }
  return url.toString();
}

export function parseServiceAccountJson(raw) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new ValidationError('Service-account key is not valid JSON.', {
      serviceAccountJson: 'Paste the complete JSON key downloaded from Google Cloud.',
    });
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.type !== 'service_account' ||
    typeof parsed.client_email !== 'string' ||
    typeof parsed.private_key !== 'string' ||
    !parsed.client_email.includes('@') ||
    !parsed.private_key.includes('PRIVATE KEY')
  ) {
    throw new ValidationError('Service-account JSON is missing required fields.', {
      serviceAccountJson: 'Expected a Google service-account key with type, client_email, and private_key.',
    });
  }
  return parsed;
}

async function getAndroidRow() {
  return prisma.providerConfiguration.findUnique({ where: { provider: ANDROID_KEY } });
}

/**
 * Builds the server-side adapter configuration. Credentials are decrypted here
 * and never returned by an API or sent to the browser.
 */
export async function getProviderConfig(providerKey = ANDROID_KEY) {
  if (providerKey === 'DEMO') return { simulated: true };
  if (providerKey !== ANDROID_KEY) return {};

  const row = await getAndroidRow();
  let serviceAccount = null;
  if (row?.credentialCiphertext) {
    try {
      serviceAccount = JSON.parse(decryptSecret(row.credentialCiphertext));
    } catch {
      throw new AppError(
        500,
        'PROVIDER_CREDENTIALS_UNREADABLE',
        'Stored Android Management credentials could not be decrypted. Re-save the service-account key in Settings.',
      );
    }
  } else if (env.android.serviceAccountJson) {
    try {
      serviceAccount = parseServiceAccountJson(env.android.serviceAccountJson);
    } catch {
      throw new ProviderNotConfiguredError('GOOGLE_SERVICE_ACCOUNT_JSON is invalid. Fix the server environment variable.');
    }
  }

  const enterpriseName = row?.enterpriseName || env.android.enterpriseName || null;
  return {
    enterpriseName,
    projectId: row?.projectId || env.android.projectId || serviceAccount?.project_id || null,
    callbackUrl: row?.callbackUrl || null,
    serviceAccount,
    credentialEmail: row?.credentialEmail || serviceAccount?.client_email || null,
    hasStoredCredentials: Boolean(row?.credentialCiphertext || env.android.serviceAccountJson),
    pendingSignupName: row?.pendingSignupName || null,
  };
}

export async function getActiveProviderKey() {
  const setting = await prisma.setting.findUnique({ where: { key: ACTIVE_PROVIDER_KEY } });
  const active = setting?.value?.provider;
  if (active === ANDROID_KEY) return active;
  // A stored DEMO selection is only honoured while the optional simulation mode is enabled.
  if (active === 'DEMO' && env.enableDemoMode) return active;
  return fallbackProvider();
}

export async function ensureActiveProviderSetting() {
  const active = await getActiveProviderKey();
  const existing = await prisma.setting.findUnique({ where: { key: ACTIVE_PROVIDER_KEY } });
  if (existing) {
    if (existing.value?.provider !== active) {
      await prisma.setting.update({ where: { key: ACTIVE_PROVIDER_KEY }, data: { value: { provider: active } } });
    }
    return active;
  }
  await prisma.setting.create({ data: { key: ACTIVE_PROVIDER_KEY, value: { provider: active } } });
  return active;
}

export async function setActiveProvider(providerValue) {
  const provider = normalizeProvider(providerValue);
  // Android Enterprise does not require credentials to be selected: devices
  // registered before setup are real Android Enterprise records, and their
  // enrollment/sync attempts honestly report NOT_CONFIGURED until Google is connected.
  await prisma.setting.upsert({
    where: { key: ACTIVE_PROVIDER_KEY },
    update: { value: { provider } },
    create: { key: ACTIVE_PROVIDER_KEY, value: { provider } },
  });
  return provider;
}

export async function saveAndroidConfiguration(input) {
  const row = await getAndroidRow();
  const data = {};

  if (input.serviceAccountJson !== undefined && input.serviceAccountJson !== '') {
    const parsed = parseServiceAccountJson(input.serviceAccountJson);
    data.credentialCiphertext = encryptSecret(JSON.stringify(parsed));
    data.credentialEmail = parsed.client_email;
    if (input.projectId === undefined && parsed.project_id) data.projectId = parsed.project_id;
    data.lastVerifiedAt = null;
    data.lastError = null;
  }

  if (input.projectId !== undefined) {
    const projectId = String(input.projectId || '').trim();
    if (projectId && !/^[a-z][a-z0-9-]{4,62}$/.test(projectId)) {
      throw new ValidationError('Invalid Google Cloud project ID.', {
        projectId: 'Use 6–63 lowercase letters, digits, or hyphens, starting with a letter.',
      });
    }
    data.projectId = projectId || null;
  }

  if (input.enterpriseName !== undefined) {
    const enterpriseName = String(input.enterpriseName || '').trim();
    if (enterpriseName && !ENTERPRISE_RE.test(enterpriseName)) {
      throw new ValidationError('Invalid enterprise name.', {
        enterpriseName: 'Use the form enterprises/LC0123456.',
      });
    }
    data.enterpriseName = enterpriseName || null;
    if (enterpriseName !== (row?.enterpriseName || null)) {
      data.lastVerifiedAt = null;
      data.lastError = null;
    }
  }

  if (input.callbackUrl !== undefined) {
    data.callbackUrl = validateCallbackUrl(String(input.callbackUrl || '').trim() || null);
  }

  const merged = await prisma.providerConfiguration.upsert({
    where: { provider: ANDROID_KEY },
    update: data,
    create: { provider: ANDROID_KEY, ...data },
  });

  // Do not keep a pending signup URL once the enterprise binding changed or no credentials exist.
  if (!merged.credentialCiphertext && !env.android.serviceAccountJson) return { row: merged, verified: null };

  const config = await getProviderConfig(ANDROID_KEY);
  if (!config.serviceAccount || !config.enterpriseName) {
    return { row: merged, verified: null };
  }

  try {
    const verification = await androidProvider.verifyConfiguration(config);
    const updated = await prisma.providerConfiguration.update({
      where: { provider: ANDROID_KEY },
      data: { lastVerifiedAt: new Date(), lastError: null },
    });
    return { row: updated, verified: verification };
  } catch (error) {
    const updated = await prisma.providerConfiguration.update({
      where: { provider: ANDROID_KEY },
      data: { lastError: error.message.slice(0, 1000) },
    });
    return { row: updated, verified: null, verificationError: error.message };
  }
}

export async function verifyAndroidConnection() {
  const config = await getProviderConfig(ANDROID_KEY);
  if (!androidProvider.isConfigured(config)) {
    throw new ProviderNotConfiguredError('Save both the service-account key and an enterprise name before verifying.');
  }
  try {
    const result = await androidProvider.verifyConfiguration(config);
    await prisma.providerConfiguration.update({
      where: { provider: ANDROID_KEY },
      data: { lastVerifiedAt: new Date(), lastError: null },
    });
    return result;
  } catch (error) {
    await prisma.providerConfiguration.updateMany({
      where: { provider: ANDROID_KEY },
      data: { lastError: error.message.slice(0, 1000) },
    });
    throw error;
  }
}

export async function startAndroidSignup(callbackUrlInput, { origin = null } = {}) {
  const config = await getProviderConfig(ANDROID_KEY);
  if (!config.serviceAccount) {
    throw new ProviderNotConfiguredError('Save a service-account key before starting Google sign-up.');
  }
  const fallbackCallback = `${(origin || env.clientOrigins[0]).replace(/\/+$/, '')}/settings`;
  const callbackUrl = validateCallbackUrl(callbackUrlInput || config.callbackUrl || fallbackCallback);
  const result = await androidProvider.createSignupUrl(config, callbackUrl);
  await prisma.providerConfiguration.upsert({
    where: { provider: ANDROID_KEY },
    update: {
      pendingSignupName: result.name,
      pendingSignupUrl: result.url,
      pendingCallbackUrl: callbackUrl,
      callbackUrl,
      lastError: null,
    },
    create: {
      provider: ANDROID_KEY,
      pendingSignupName: result.name,
      pendingSignupUrl: result.url,
      pendingCallbackUrl: callbackUrl,
      callbackUrl,
    },
  });
  return { url: result.url, callbackUrl, signupUrlName: result.name };
}

export async function completeAndroidSignup({ enterpriseToken, enterpriseDisplayName }) {
  const row = await getAndroidRow();
  if (!row?.pendingSignupName) {
    throw new AppError(409, 'SIGNUP_NOT_STARTED', 'Start the Google sign-up flow from Settings before completing it.');
  }
  const token = String(enterpriseToken || '').trim();
  if (!token) {
    throw new ValidationError('Missing enterprise token from Google.', {
      enterpriseToken: 'Google did not return an enterprise token. Start the sign-up flow again.',
    });
  }
  const config = await getProviderConfig(ANDROID_KEY);
  const result = await androidProvider.completeSignup(config, {
    signupUrlName: row.pendingSignupName,
    enterpriseToken: token,
    enterpriseDisplayName: enterpriseDisplayName || 'Phone Rental Shop',
  });
  const updated = await prisma.providerConfiguration.update({
    where: { provider: ANDROID_KEY },
    data: {
      enterpriseName: result.enterpriseName,
      pendingSignupName: null,
      pendingSignupUrl: null,
      pendingCallbackUrl: null,
      lastVerifiedAt: new Date(),
      lastError: null,
    },
  });
  return { enterpriseName: updated.enterpriseName, displayName: result.displayName };
}

/**
 * Small provider status object for the session payload (topbar pill, banners).
 * It never contains credentials.
 */
export async function getProviderSessionSummary() {
  const [activeProvider, row] = await Promise.all([getActiveProviderKey(), getAndroidRow()]);
  let config = {};
  let configError = null;
  try {
    config = await getProviderConfig(ANDROID_KEY);
  } catch (error) {
    configError = error.message;
  }
  const configured = !configError && androidProvider.isConfigured(config);
  return {
    activeProvider,
    isDemo: androidProvider.isDemo && activeProvider === 'DEMO',
    demoEnabled: env.enableDemoMode,
    androidConfigured: configured,
    androidEnterpriseName: config.enterpriseName || row?.enterpriseName || null,
    androidLastError: configError || row?.lastError || null,
  };
}

export async function getProviderSummary(req = null) {
  const activeProvider = await getActiveProviderKey();
  const row = await getAndroidRow();
  let config;
  let configError = null;
  try {
    config = await getProviderConfig(ANDROID_KEY);
  } catch (error) {
    configError = error.message;
    config = { hasStoredCredentials: Boolean(row?.credentialCiphertext), enterpriseName: row?.enterpriseName || null };
  }
  const configured = !configError && androidProvider.isConfigured(config);
  const secure = env.isProduction || env.cookieSecure;

  // Prefer the origin the admin is actually using (single-origin deployment);
  // fall back to CLIENT_ORIGIN when called outside a request (seed, tests).
  let requestOrigin = null;
  if (req?.get?.('host')) {
    const forwarded = String(req.get('x-forwarded-proto') || '').split(',')[0].trim();
    const protocol = env.trustProxy > 0 && forwarded ? forwarded : req.protocol;
    requestOrigin = `${protocol}://${req.get('host')}`;
  }

  return {
    activeProvider,
    demoEnabled: env.enableDemoMode,
    providers: listProviders()
      .filter((provider) => provider.key !== 'UNMANAGED')
      .map((provider) => ({
        ...provider,
        configured: provider.key === 'DEMO' ? true : configured,
      })),
    demo: {
      available: env.enableDemoMode,
      label: demoProvider.label,
    },
    android: {
      configured,
      configError,
      hasCredentials: Boolean(config?.hasStoredCredentials),
      credentialEmail: config?.credentialEmail || row?.credentialEmail || null,
      projectId: config?.projectId || row?.projectId || null,
      enterpriseName: config?.enterpriseName || row?.enterpriseName || null,
      callbackUrl: row?.callbackUrl || null,
      lastVerifiedAt: row?.lastVerifiedAt || null,
      lastError: configError || row?.lastError || null,
      pendingSignup: row?.pendingSignupName
        ? { signupUrlName: row.pendingSignupName, url: row.pendingSignupUrl, callbackUrl: row.pendingCallbackUrl }
        : null,
      callbackUrlSuggestion: `${(requestOrigin || env.clientOrigins[0]).replace(/\/+$/, '')}/settings`,
    },
    securityNotice:
      'Service-account JSON is encrypted at rest and is never returned to the browser. Google sign-up callback URLs must be HTTPS (localhost HTTP is accepted only for local testing).',
  };
}
