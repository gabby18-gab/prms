import crypto from 'node:crypto';
import { JWT } from 'google-auth-library';
import { DeviceManagementProvider } from './provider.interface.js';
import { ProviderApiError, ProviderNotConfiguredError } from '../../lib/errors.js';

const API_BASE = 'https://androidmanagement.googleapis.com/v1';
const SCOPE = 'https://www.googleapis.com/auth/androidmanagement';
const tokenCache = new Map();

/**
 * The API base can be redirected to a local mock server in tests only
 * (NODE_ENV=test + ANDROID_MANAGEMENT_API_BASE). Production always talks to Google.
 */
function resolveApiBase() {
  const override = process.env.NODE_ENV === 'test' ? process.env.ANDROID_MANAGEMENT_API_BASE : '';
  return (override || API_BASE).replace(/\/+$/, '');
}

function cacheKey(serviceAccount) {
  return crypto
    .createHash('sha256')
    .update(`${serviceAccount.client_email}:${serviceAccount.private_key}`)
    .digest('hex');
}

async function getAccessToken(serviceAccount) {
  const key = cacheKey(serviceAccount);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  try {
    const jwt = new JWT({
      email: serviceAccount.client_email,
      key: String(serviceAccount.private_key).replace(/\\n/g, '\n'),
      scopes: [SCOPE],
    });
    const tokens = await jwt.authorize();
    if (!tokens?.access_token) throw new Error('No access token returned.');
    const expiresAt = tokens.expiry_date || Date.now() + 30 * 60 * 1000;
    tokenCache.set(key, { token: tokens.access_token, expiresAt });
    return tokens.access_token;
  } catch (error) {
    throw new ProviderApiError(
      `Could not authenticate with the Android Management API. Check the service-account key, that the Android Management API is enabled, and that the account has the "Android Management User" role. (${error.message})`,
    );
  }
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function latestDate(...values) {
  return (
    values
      .map(parseDate)
      .filter(Boolean)
      .sort((a, b) => b.getTime() - a.getTime())[0] || null
  );
}

function mapRemoteDevice(remote, thresholdMinutes) {
  const state = remote.state || 'DEVICE_STATE_UNSPECIFIED';
  const enrolledStates = ['ACTIVE', 'PROVISIONING', 'DISABLED', 'LOST', 'PREPARING_FOR_MIGRATION'];
  const enrollmentStatus = enrolledStates.includes(state) ? 'ENROLLED' : 'NOT_ENROLLED';
  const lastStatusReportAt = parseDate(remote.lastStatusReportTime);
  const lastSyncAt = parseDate(remote.lastPolicySyncTime) || lastStatusReportAt;
  const lastSeen = latestDate(remote.lastStatusReportTime, remote.lastPolicySyncTime);
  const active = ['ACTIVE', 'PROVISIONING'].includes(state);

  let connectionStatus = 'UNKNOWN';
  if (enrolledStates.includes(state)) {
    connectionStatus =
      active && lastSeen && Date.now() - lastSeen.getTime() <= thresholdMinutes * 60_000 ? 'ONLINE' : 'OFFLINE';
  }

  return {
    providerDeviceName: remote.name || null,
    enrollmentStatus,
    connectionStatus,
    lastSyncAt,
    lastStatusReportAt,
    model: remote.hardwareInfo?.model || null,
    androidVersion: remote.softwareInfo?.androidVersion || null,
    state,
    appliedPolicyName: remote.appliedPolicyName || null,
    appliedPolicyVersion: remote.appliedPolicyVersion ? String(remote.appliedPolicyVersion) : null,
    policyCompliant: typeof remote.policyCompliant === 'boolean' ? remote.policyCompliant : null,
  };
}

/**
 * Android Enterprise adapter using Google's Android Management API.
 *
 * Requirements (see docs/ANDROID_ENTERPRISE.md):
 *  - Google Cloud project with the Android Management API enabled
 *  - Service account with the "Android Management User" role (or equivalent)
 *  - A customer-managed enterprise created through the sign-up flow
 *  - Factory-reset, Google-certified Android devices enrolled as fully managed
 *
 * Eligibility, quotas, and production access are controlled by Google. PRMS
 * does not bypass enrollment, device-owner protections, or Google approval.
 */
export class AndroidEnterpriseProvider extends DeviceManagementProvider {
  constructor({ onlineThresholdMinutes = 15, accessTokenProvider = null } = {}) {
    super({
      key: 'ANDROID_MANAGEMENT',
      label: 'Android Enterprise (Android Management API)',
      isDemo: false,
      capabilities: {
        enrollment: true,
        applicationAllowlist: true,
        applicationBlocking: true,
        managedConfiguration: true,
        policySync: true,
        statusReporting: true,
      },
    });
    this.onlineThresholdMinutes = onlineThresholdMinutes;
    /** Test seam: tests may supply a static/fake access token instead of signing a JWT. */
    this.accessTokenProvider = accessTokenProvider;
  }

  async getToken(serviceAccount) {
    if (this.accessTokenProvider) return this.accessTokenProvider(serviceAccount);
    return getAccessToken(serviceAccount);
  }

  async apiRequest({ method = 'GET', path, query, body, serviceAccount }) {
    const token = await this.getToken(serviceAccount);
    const url = new URL(`${resolveApiBase()}/${String(path).replace(/^\/+/, '')}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
      }
    }

    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new ProviderApiError(`Could not reach the Android Management API: ${error.message}`);
    }

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const apiMessage = payload?.error?.message || text || response.statusText || 'Unknown provider error';
      throw new ProviderApiError(
        `Android Management API error (${response.status}): ${apiMessage}`,
        response.status,
        payload?.error?.status || null,
      );
    }
    return payload || {};
  }

  isConfigured(config) {
    const sa = config?.serviceAccount;
    const enterprise = config?.enterpriseName;
    return Boolean(sa?.client_email && sa?.private_key && enterprise && /^enterprises\/[A-Za-z0-9]+$/.test(enterprise));
  }

  assertDeviceBelongs(device) {
    if (device.managementProvider !== 'ANDROID_MANAGEMENT') {
      throw new ProviderNotConfiguredError(
        'This device is not registered with the Android Enterprise provider. Register it while Android Enterprise mode is active.',
      );
    }
  }

  serviceAccountAndEnterprise(config) {
    const sa = config?.serviceAccount;
    if (!sa || !sa.client_email || !sa.private_key) {
      throw new ProviderNotConfiguredError(
        'Android Management credentials are not configured. Add a service-account JSON key in Settings → Device Management.',
      );
    }
    const enterprise = config?.enterpriseName;
    if (!enterprise || !/^enterprises\/[A-Za-z0-9]+$/.test(enterprise)) {
      throw new ProviderNotConfiguredError(
        'Android Enterprise is not bound yet. Complete the Google sign-up flow or provide an existing enterprise name in Settings → Device Management.',
      );
    }
    return { sa, enterprise };
  }

  async verifyConfiguration(config) {
    const { sa, enterprise } = this.serviceAccountAndEnterprise(config);
    const data = await this.apiRequest({ path: enterprise, serviceAccount: sa });
    return {
      ok: true,
      enterpriseName: data.name || enterprise,
      displayName: data.enterpriseDisplayName || null,
      message: 'Connected to the Android Management API successfully.',
    };
  }

  async createSignupUrl(config, callbackUrl) {
    const sa = config?.serviceAccount;
    if (!sa?.client_email || !sa?.private_key) {
      throw new ProviderNotConfiguredError('Save a service-account JSON key before starting Google sign-up.');
    }
    const projectId = config.projectId || config.serviceAccount.project_id;
    if (!projectId) {
      throw new ProviderNotConfiguredError(
        'A Google Cloud project ID is required. It is normally read from the service-account JSON.',
      );
    }
    const data = await this.apiRequest({
      method: 'POST',
      path: 'signupUrls',
      query: { projectId, callbackUrl },
      body: {},
      serviceAccount: sa,
    });
    return { name: data.name, url: data.url };
  }

  async completeSignup(config, { signupUrlName, enterpriseToken, enterpriseDisplayName }) {
    const sa = config?.serviceAccount;
    if (!sa?.client_email || !sa?.private_key) {
      throw new ProviderNotConfiguredError('Save a service-account JSON key before completing Google sign-up.');
    }
    const projectId = config.projectId || config.serviceAccount.project_id;
    if (!projectId) {
      throw new ProviderNotConfiguredError(
        'A Google Cloud project ID is required. It is normally read from the service-account JSON.',
      );
    }
    const data = await this.apiRequest({
      method: 'POST',
      path: 'enterprises',
      query: { projectId, signupUrlName, enterpriseToken },
      body: enterpriseDisplayName ? { enterpriseDisplayName } : {},
      serviceAccount: sa,
    });
    return { enterpriseName: data.name, displayName: data.enterpriseDisplayName || null };
  }

  /**
   * Google applies `enterprises/{id}/policies/default` to any enrollment token that does
   * not name a policy. A newly created enterprise starts with NO policies at all, so a
   * token without policyName makes the phone fail enrollment ("Couldn't set up your work
   * profile"). Make sure the default policy exists before handing out any token.
   */
  async ensureDefaultPolicy(config = {}) {
    const { sa, enterprise } = this.serviceAccountAndEnterprise(config);
    const policyName = `${enterprise}/policies/default`;
    try {
      await this.apiRequest({ path: policyName, serviceAccount: sa });
      return policyName;
    } catch (error) {
      if (error?.providerStatus !== 404) throw error;
    }
    await this.apiRequest({
      method: 'PATCH',
      path: policyName,
      body: {
        applications: [],
        playStoreMode: 'BLACKLIST',
      },
      serviceAccount: sa,
    });
    return policyName;
  }

  async createEnrollmentToken(device, config = {}, { policyName = null, enrollmentMode = 'WORK_PROFILE' } = {}) {
    this.assertDeviceBelongs(device);
    const { sa, enterprise } = this.serviceAccountAndEnterprise(config);
    // Never create a token without a policy: on a fresh enterprise the implicit
    // "default" policy does not exist and Google rejects the phone's enrollment.
    if (!policyName) policyName = await this.ensureDefaultPolicy(config);
    const body = {
      // Work-profile codes stay valid for 24 hours so an expired code is not one more
      // obstacle during work-profile troubleshooting. Fully-managed first-boot codes
      // remain short-lived and single-use.
      duration: enrollmentMode === 'FULLY_MANAGED' ? '3600s' : '86400s',
      // Work-profile enrollment is often retried after a first failed attempt on the
      // phone. A single-use token would be consumed by that failed attempt and every
      // retry would fail with the same generic Google error, so work-profile tokens
      // stay usable for their full 1-hour lifetime. Fully-managed tokens remain single-use.
      oneTimeOnly: enrollmentMode === 'FULLY_MANAGED',
      // additionalData is echoed back by the API on the enrolled device, which lets
      // PRMS match the physical phone to this inventory record.
      additionalData: device.id,
      // WORK_PROFILE (default): personally-owned device with a work profile, enrolled from the
      // Android Device Policy app on an already-set-up phone. No factory reset is required.
      // FULLY_MANAGED: company-owned device enrolled from the first-boot wizard, which requires a
      // factory reset. Google's enums are PERSONAL_USAGE_ALLOWED / PERSONAL_USAGE_DISALLOWED.
      allowPersonalUsage:
        enrollmentMode === 'FULLY_MANAGED' ? 'PERSONAL_USAGE_DISALLOWED' : 'PERSONAL_USAGE_ALLOWED',
    };
    if (policyName) body.policyName = policyName;
    const data = await this.apiRequest({
      method: 'POST',
      path: `${enterprise}/enrollmentTokens`,
      body,
      serviceAccount: sa,
    });
    return {
      simulated: false,
      tokenName: data.name || null,
      value: data.value || null,
      qrCode: data.qrCode || null,
      expiresAt: parseDate(data.expirationTimestamp) || new Date(Date.now() + 60 * 60 * 1000),
    };
  }

  async listRemoteDevices(config) {
    const { sa, enterprise } = this.serviceAccountAndEnterprise(config);
    const devices = [];
    let pageToken;
    do {
      const data = await this.apiRequest({
        path: `${enterprise}/devices`,
        query: { pageSize: 100, pageToken },
        serviceAccount: sa,
      });
      devices.push(...(data.devices || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return devices;
  }

  async refreshEnrollment(device, config = {}) {
    this.assertDeviceBelongs(device);
    const { sa } = this.serviceAccountAndEnterprise(config);
    let remote = null;

    if (device.providerDeviceName) {
      remote = await this.getRemoteDevice(device.providerDeviceName, sa);
    }
    if (!remote) {
      const all = await this.listRemoteDevices(config);
      remote =
        all.find((item) => item.enrollmentTokenData === device.id) ||
        all.find((item) => item.enrollmentTokenName && item.enrollmentTokenName === device.enrollmentTokenName) ||
        all.find(
          (item) => item.name && device.serialNumber && item.hardwareInfo?.serialNumber === device.serialNumber,
        ) ||
        null;
    }

    if (!remote) {
      return {
        found: false,
        enrollmentStatus: 'PENDING',
        message:
          device.enrollmentTokenExpiresAt && new Date(device.enrollmentTokenExpiresAt) < new Date()
            ? 'The enrollment token has expired and the device has not appeared in Android Enterprise yet. Generate a new QR code.'
            : 'No enrolled device matched yet. Finish setup on the phone, then check again.',
      };
    }

    return { found: true, ...mapRemoteDevice(remote, this.onlineThresholdMinutes) };
  }

  async getRemoteDevice(providerDeviceName, sa) {
    if (!providerDeviceName || !providerDeviceName.startsWith('enterprises/') || !providerDeviceName.includes('/devices/')) {
      return null;
    }
    try {
      return await this.apiRequest({ path: providerDeviceName, serviceAccount: sa });
    } catch (error) {
      if (error instanceof ProviderApiError && error.providerStatus === 404) return null;
      throw error;
    }
  }

  async getDeviceStatus(device, config = {}) {
    this.assertDeviceBelongs(device);
    const { sa } = this.serviceAccountAndEnterprise(config);
    if (!device.providerDeviceName) {
      throw new ProviderApiError('This device is not enrolled with Android Enterprise yet. Complete enrollment first.');
    }
    const remote = await this.apiRequest({ path: device.providerDeviceName, serviceAccount: sa });
    return { found: true, ...mapRemoteDevice(remote, this.onlineThresholdMinutes) };
  }

  async syncPolicy(device, devicePolicy, policy, config = {}) {
    this.assertDeviceBelongs(device);
    const { sa, enterprise } = this.serviceAccountAndEnterprise(config);
    if (!device.providerDeviceName) {
      throw new ProviderApiError('This device is not enrolled with Android Enterprise yet. Complete enrollment first.');
    }

    const policyName = `${enterprise}/policies/${policy.id}`;
    const applications = (policy.applications || []).map((entry) => {
      const access = entry.access;
      const appPolicy = {
        packageName: entry.application.packageName,
        installType: access === 'BLOCKED' ? 'BLOCKED' : 'AVAILABLE',
      };
      if (access === 'ALLOWED' && entry.managedConfiguration && typeof entry.managedConfiguration === 'object') {
        appPolicy.managedConfiguration = entry.managedConfiguration;
      }
      return appPolicy;
    });

    const updateMask = 'applications,playStoreMode,advancedSecurityOverrides.untrustedAppsPolicy';
    const remotePolicy = await this.apiRequest({
      method: 'PATCH',
      path: policyName,
      query: { updateMask },
      body: {
        applications,
        playStoreMode: policy.strictAllowlist ? 'WHITELIST' : 'BLACKLIST',
        advancedSecurityOverrides: {
          untrustedAppsPolicy: policy.strictAllowlist ? 'DISALLOW_INSTALL' : 'ALLOW_INSTALL_DEVICE_WIDE',
        },
      },
      serviceAccount: sa,
    });
    const providerPolicyVersion = String(remotePolicy.version ?? '');

    // Assign this policy to the managed device. This is what asks Android
    // Device Policy to fetch and apply the new policy.
    await this.apiRequest({
      method: 'PATCH',
      path: device.providerDeviceName,
      query: { updateMask: 'policyName' },
      body: { policyName },
      serviceAccount: sa,
    });

    const remoteDevice = await this.apiRequest({ path: device.providerDeviceName, serviceAccount: sa });
    const mapped = mapRemoteDevice(remoteDevice, this.onlineThresholdMinutes);
    const applied =
      mapped.appliedPolicyName === policyName &&
      Number(mapped.appliedPolicyVersion || 0) >= Number(remotePolicy.version || 0) &&
      ['ACTIVE', 'PROVISIONING'].includes(mapped.state);

    return {
      syncStatus: applied ? 'SYNCED' : 'PENDING',
      appliedVersion: applied ? devicePolicy.desiredVersion : null,
      providerPolicyName: policyName,
      providerPolicyVersion: providerPolicyVersion || null,
      message: applied
        ? `Policy confirmed by Android Management API: the device reports policy version ${remotePolicy.version} as applied.`
        : `Policy published to Android Enterprise (policy version ${remotePolicy.version || 'unknown'}). Waiting for the device to fetch and confirm it. Keep the phone online, then check status again.`,
      deviceUpdates: {
        connectionStatus: mapped.connectionStatus,
        lastSyncAt: mapped.lastSyncAt,
        lastStatusReportAt: mapped.lastStatusReportAt,
        model: mapped.model,
        androidVersion: mapped.androidVersion,
        failureReason: null,
      },
    };
  }
}
