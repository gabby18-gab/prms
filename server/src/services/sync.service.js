import { prisma } from '../lib/prisma.js';
import { writeAudit } from '../lib/audit.js';
import { AppError, NotFoundError, ProviderNotConfiguredError } from '../lib/errors.js';
import { getProviderForDevice } from './deviceManagement/index.js';
import { getProviderConfig } from './providerConfig.service.js';

const policyInclude = {
  applications: { include: { application: true } },
};

async function loadDeviceForSync(deviceId) {
  const device = await prisma.device.findUnique({
    where: { id: deviceId },
    include: {
      devicePolicy: { include: { policy: { include: policyInclude } } },
    },
  });
  if (!device) throw new NotFoundError('Device');
  return device;
}

function auditSync(req, device, result, policy) {
  return writeAudit({
    adminId: req?.admin?.id,
    action: 'POLICY_SYNC',
    entityType: 'device',
    entityId: device.id,
    description: `Policy synchronization for ${device.deviceCode}: ${result.syncStatus}${result.simulated ? ' (demo simulation)' : ''}.`,
    metadata: {
      deviceCode: device.deviceCode,
      provider: device.managementProvider,
      policyId: policy?.id || null,
      policyName: policy?.name || null,
      syncStatus: result.syncStatus,
      simulated: Boolean(result.simulated),
      message: result.message,
    },
    req,
  });
}

function providerConfigFor(provider) {
  return provider.key === 'ANDROID_MANAGEMENT' ? getProviderConfig('ANDROID_MANAGEMENT') : Promise.resolve({});
}

/**
 * Synchronizes one device's assigned policy with the device's own provider.
 *
 * Never throws for provider availability/API failures: the failure is persisted
 * on DevicePolicy and returned so the UI can show Pending / Failed / Not
 * Configured. Only a missing device or an archived device is an HTTP error.
 */
export async function syncDevicePolicy(deviceId, req) {
  const device = await loadDeviceForSync(deviceId);
  if (device.archivedAt) {
    throw new AppError(409, 'DEVICE_ARCHIVED', 'Retired devices cannot be synchronized. Restore is not available for archived inventory.');
  }

  const policy = device.devicePolicy?.policy || null;
  const devicePolicy = device.devicePolicy;
  const attemptedAt = new Date();

  if (!devicePolicy || !policy) {
    const result = {
      deviceId: device.id,
      deviceCode: device.deviceCode,
      policyId: null,
      syncStatus: 'NOT_CONFIGURED',
      appliedVersion: null,
      providerPolicyName: null,
      providerPolicyVersion: null,
      simulated: false,
      message: 'No application policy is assigned to this device.',
      attemptedAt,
    };
    await writeAudit({
      adminId: req?.admin?.id,
      action: 'POLICY_SYNC',
      entityType: 'device',
      entityId: device.id,
      description: `Policy synchronization for ${device.deviceCode}: NOT_CONFIGURED (no policy assigned).`,
      metadata: { deviceCode: device.deviceCode, provider: device.managementProvider, syncStatus: 'NOT_CONFIGURED' },
      req,
    });
    return result;
  }

  const provider = getProviderForDevice(device);
  let result;

  try {
    const config = await providerConfigFor(provider);
    if (!provider.isConfigured(config)) {
      throw new ProviderNotConfiguredError(
        provider.key === 'ANDROID_MANAGEMENT'
          ? 'Android Enterprise is not configured or not verified. Complete provider configuration in Settings.'
          : provider.key === 'UNMANAGED'
            ? 'This device was registered without a management provider.'
            : 'The provider is not configured.',
      );
    }
    result = await provider.syncPolicy(device, devicePolicy, policy, config);
  } catch (error) {
    const notConfigured = error instanceof ProviderNotConfiguredError;
    result = {
      syncStatus: notConfigured ? 'NOT_CONFIGURED' : 'FAILED',
      appliedVersion: null,
      providerPolicyName: devicePolicy.providerPolicyName,
      providerPolicyVersion: devicePolicy.providerPolicyVersion,
      simulated: false,
      message: error.message || 'The provider could not synchronize the policy.',
    };
  }

  const succeeded = ['SYNCED', 'DEMO_SIMULATED'].includes(result.syncStatus);
  const updateData = {
    syncStatus: result.syncStatus,
    syncMessage: result.message,
    lastAttemptAt: attemptedAt,
    providerPolicyName: result.providerPolicyName ?? devicePolicy.providerPolicyName,
    providerPolicyVersion: result.providerPolicyVersion ?? devicePolicy.providerPolicyVersion,
    ...(succeeded ? { appliedVersion: devicePolicy.desiredVersion, lastSyncedAt: attemptedAt } : {}),
  };

  const updatedPolicy = await prisma.devicePolicy.update({
    where: { id: devicePolicy.id },
    data: updateData,
  });

  const deviceData = {};
  if (result.deviceUpdates) {
    const du = result.deviceUpdates;
    if (du.connectionStatus) deviceData.connectionStatus = du.connectionStatus;
    if (du.lastStatusReportAt !== undefined) deviceData.lastStatusReportAt = du.lastStatusReportAt;
    if (du.model) deviceData.model = du.model;
    if (du.androidVersion) deviceData.androidVersion = du.androidVersion;
    if (du.enrollmentStatus && device.enrollmentStatus !== 'ENROLLED') deviceData.enrollmentStatus = du.enrollmentStatus;
    if (result.syncStatus === 'SYNCED' && du.lastSyncAt) deviceData.lastSyncAt = du.lastSyncAt;
    if (du.failureReason !== undefined) deviceData.failureReason = du.failureReason;
  }
  if (result.syncStatus === 'DEMO_SIMULATED' && !result.simulated) result.simulated = true;
  if (result.syncStatus === 'DEMO_SIMULATED') deviceData.lastSyncAt = attemptedAt;
  if (result.syncStatus === 'FAILED') deviceData.failureReason = result.message;
  if (result.syncStatus === 'SYNCED' && !deviceData.lastSyncAt) deviceData.lastSyncAt = attemptedAt;
  if (Object.keys(deviceData).length > 0) {
    await prisma.device.update({ where: { id: device.id }, data: deviceData });
  }

  const summary = {
    deviceId: device.id,
    deviceCode: device.deviceCode,
    policyId: policy.id,
    policyName: policy.name,
    syncStatus: result.syncStatus,
    appliedVersion: succeeded ? devicePolicy.desiredVersion : updatedPolicy.appliedVersion,
    desiredVersion: devicePolicy.desiredVersion,
    providerPolicyName: updatedPolicy.providerPolicyName,
    providerPolicyVersion: updatedPolicy.providerPolicyVersion,
    simulated: result.syncStatus === 'DEMO_SIMULATED',
    message: result.message,
    attemptedAt,
  };

  await auditSync(req, device, summary, policy);
  return summary;
}

export async function syncDevices(deviceIds, req) {
  const results = [];
  for (const id of deviceIds) {
    try {
      results.push(await syncDevicePolicy(id, req));
    } catch (error) {
      results.push({
        deviceId: id,
        syncStatus: 'FAILED',
        message: error.message || 'Synchronization failed.',
      });
    }
  }
  return results;
}

function applyRemoteSnapshot(device, snapshot) {
  const data = {};
  if (snapshot.providerDeviceName && snapshot.providerDeviceName !== device.providerDeviceName) {
    data.providerDeviceName = snapshot.providerDeviceName;
  }
  if (snapshot.enrollmentStatus) data.enrollmentStatus = snapshot.enrollmentStatus;
  if (snapshot.connectionStatus) data.connectionStatus = snapshot.connectionStatus;
  if (snapshot.lastSyncAt !== undefined) data.lastSyncAt = snapshot.lastSyncAt;
  if (snapshot.lastStatusReportAt !== undefined) data.lastStatusReportAt = snapshot.lastStatusReportAt;
  if (snapshot.model) data.model = snapshot.model;
  if (snapshot.androidVersion) data.androidVersion = snapshot.androidVersion;
  if (snapshot.enrollmentStatus === 'ENROLLED') {
    data.failureReason = null;
    data.enrollmentTokenName = null;
    data.enrollmentTokenValue = null;
    data.enrollmentTokenExpiresAt = null;
    data.enrollmentQrData = null;
  }
  return data;
}

function snapshotMessage(result) {
  if (result.message) return result.message;
  if (result.simulated) return 'DEMO ONLY: status was read from local demo data, not from a phone.';
  return 'Device status refreshed from Android Enterprise.';
}

/**
 * Marks a device policy as SYNCED when the provider reports that the phone has
 * applied the remote policy version that was published for the current
 * desiredVersion. A policy edit clears providerPolicyVersion, so an old remote
 * version can never confirm a newer, unpublished policy.
 */
async function confirmPolicyFromSnapshot(device, snapshot) {
  const dp = device.devicePolicy;
  if (
    !dp ||
    !dp.providerPolicyVersion ||
    !snapshot?.appliedPolicyName ||
    snapshot.appliedPolicyName !== dp.providerPolicyName ||
    Number(snapshot.appliedPolicyVersion || 0) < Number(dp.providerPolicyVersion)
  ) {
    return false;
  }
  if (dp.syncStatus === 'SYNCED' && dp.appliedVersion === dp.desiredVersion) return false;

  await prisma.devicePolicy.update({
    where: { id: dp.id },
    data: {
      syncStatus: 'SYNCED',
      appliedVersion: dp.desiredVersion,
      lastSyncedAt: snapshot.lastSyncAt || new Date(),
      syncMessage: `Policy confirmed by Android Management API (device applied version ${snapshot.appliedPolicyVersion}).`,
    },
  });
  return true;
}

/**
 * Refreshes enrollment/connection state. For Android Enterprise this also
 * matches a newly enrolled phone to this PRMS record using enrollment-token
 * additionalData or the stored provider device name.
 */
export async function refreshDevice(deviceId, req, { auditAction = 'DEVICE_ENROLLMENT_REFRESH' } = {}) {
  const device = await loadDeviceForSync(deviceId);
  if (device.archivedAt) throw new AppError(409, 'DEVICE_ARCHIVED', 'Retired devices cannot be refreshed.');
  const provider = getProviderForDevice(device);
  const config = await providerConfigFor(provider);

  if (provider.key !== 'UNMANAGED' && !provider.isConfigured(config)) {
    throw new ProviderNotConfiguredError(
      provider.key === 'ANDROID_MANAGEMENT'
        ? 'Android Enterprise is not configured. Complete provider setup in Settings.'
        : 'The provider is not configured.',
    );
  }

  const snapshot = provider.key === 'UNMANAGED' ? { found: false } : await provider.refreshEnrollment(device, config);
  let updatedDevice = device;
  let policyUpdated = false;

  if (snapshot.found) {
    const data = applyRemoteSnapshot(device, snapshot);
    // Demo enrollment is simulated through the enrollment service; refresh keeps local state.
    if (provider.isDemo) {
      delete data.enrollmentStatus;
      delete data.enrollmentTokenName;
      delete data.enrollmentTokenExpiresAt;
      delete data.enrollmentQrData;
    }
    if (Object.keys(data).length > 0) {
      updatedDevice = await prisma.device.update({
        where: { id: device.id },
        data,
        include: { devicePolicy: { include: { policy: { include: policyInclude } } } },
      });
    }

    if (!provider.isDemo) {
      policyUpdated = await confirmPolicyFromSnapshot(device, snapshot);
    }
  } else if (provider.key === 'ANDROID_MANAGEMENT' && device.enrollmentStatus === 'NOT_ENROLLED' && device.enrollmentTokenName) {
    await prisma.device.update({ where: { id: device.id }, data: { enrollmentStatus: 'PENDING' } });
  }

  const message = snapshotMessage(snapshot);
  await writeAudit({
    adminId: req?.admin?.id,
    action: auditAction,
    entityType: 'device',
    entityId: device.id,
    description: snapshot.found
      ? `Enrollment/status refreshed for ${device.deviceCode}: ${snapshot.enrollmentStatus || device.enrollmentStatus}.`
      : `Enrollment/status refresh for ${device.deviceCode}: ${message}`,
    metadata: {
      deviceCode: device.deviceCode,
      provider: device.managementProvider,
      found: Boolean(snapshot.found),
      simulated: Boolean(provider.isDemo),
      enrollmentStatus: snapshot.enrollmentStatus || device.enrollmentStatus,
      connectionStatus: snapshot.connectionStatus || device.connectionStatus,
    },
    req,
  });

  return {
    found: Boolean(snapshot.found),
    simulated: Boolean(provider.isDemo),
    enrollmentStatus: snapshot.enrollmentStatus || updatedDevice.enrollmentStatus,
    connectionStatus: snapshot.connectionStatus || updatedDevice.connectionStatus,
    message,
    policyUpdated,
    device: { ...updatedDevice, enrollmentQrData: undefined, enrollmentTokenValue: undefined },
  };
}

/**
 * Creates enrollment material. For demo devices this is explicitly a simulated
 * enrollment. For Android Enterprise it requests a one-time token + QR payload
 * from the Android Management API.
 */
export async function generateEnrollment(deviceId, req, { mode } = {}) {
  const device = await loadDeviceForSync(deviceId);
  if (device.archivedAt) throw new AppError(409, 'DEVICE_ARCHIVED', 'Retired devices cannot be enrolled.');
  const provider = getProviderForDevice(device);
  const config = await providerConfigFor(provider);

  if (provider.key === 'UNMANAGED') {
    throw new ProviderNotConfiguredError(
      'This device was registered without a management provider. Register a new device while Android Enterprise mode is active to enroll it.',
    );
  }
  if (!provider.isConfigured(config)) {
    throw new ProviderNotConfiguredError('Android Enterprise is not configured. Complete provider setup in Settings.');
  }

  if (provider.isDemo) {
    const now = new Date();
    const updated = await prisma.device.update({
      where: { id: device.id },
      data: {
        enrollmentStatus: 'ENROLLED',
        providerDeviceName: device.providerDeviceName || `demo://devices/${device.id}`,
        connectionStatus: 'ONLINE',
        lastStatusReportAt: now,
        lastSyncAt: device.lastSyncAt || now,
        failureReason: null,
        enrollmentTokenName: null,
        enrollmentTokenValue: null,
        enrollmentTokenExpiresAt: null,
        enrollmentQrData: null,
      },
      include: { devicePolicy: { include: { policy: { include: policyInclude } } } },
    });
    await writeAudit({
      adminId: req?.admin?.id,
      action: 'DEVICE_ENROLLMENT_DEMO',
      entityType: 'device',
      entityId: device.id,
      description: `Demo enrollment simulated for ${device.deviceCode}. No real device was enrolled.`,
      metadata: { deviceCode: device.deviceCode, simulated: true },
      req,
    });
    return {
      simulated: true,
      enrolled: true,
      message: 'DEMO ONLY: simulated enrollment completed in local data. No real phone was enrolled.',
      device: { ...updated, enrollmentQrData: undefined, enrollmentTokenValue: undefined },
    };
  }

  if (device.providerDeviceName || device.enrollmentStatus === 'ENROLLED') {
    throw new AppError(409, 'ALREADY_ENROLLED', 'This device is already enrolled with Android Enterprise.');
  }

  // WORK_PROFILE (default): enroll an already-set-up phone from the Android Device
  // Policy app — no factory reset. FULLY_MANAGED: classic company-owned enrollment
  // from the first-boot wizard, which does require a factory reset.
  const enrollmentMode = mode === 'FULLY_MANAGED' ? 'FULLY_MANAGED' : 'WORK_PROFILE';

  // If the device already has a policy published to Google, attach it to the
  // enrollment token so a freshly provisioned phone picks it up immediately.
  const token = await provider.createEnrollmentToken(device, config, {
    policyName: device.devicePolicy?.providerPolicyName || null,
    enrollmentMode,
  });
  const updated = await prisma.device.update({
    where: { id: device.id },
    data: {
      enrollmentStatus: 'PENDING',
      enrollmentTokenName: token.tokenName,
      enrollmentTokenValue: token.value || null,
      enrollmentTokenExpiresAt: token.expiresAt,
      enrollmentQrData: token.qrCode,
      enrollmentMode,
      failureReason: null,
    },
  });

  const enrollmentLink = token.value
    ? `https://enterprise.google.com/android/enroll?et=${encodeURIComponent(token.value)}`
    : null;

  await writeAudit({
    adminId: req?.admin?.id,
    action: 'DEVICE_ENROLLMENT_TOKEN_CREATED',
    entityType: 'device',
    entityId: device.id,
    description: `Android Enterprise enrollment token (${enrollmentMode === 'FULLY_MANAGED' ? 'fully managed' : 'work profile'}) created for ${device.deviceCode}.`,
    metadata: {
      deviceCode: device.deviceCode,
      provider: 'ANDROID_MANAGEMENT',
      enrollmentMode,
      tokenName: token.tokenName,
      expiresAt: token.expiresAt,
    },
    req,
  });

  return {
    simulated: false,
    enrolled: false,
    enrollmentMode,
    tokenName: token.tokenName,
    tokenValue: token.value || null,
    enrollmentLink,
    qrCode: token.qrCode,
    expiresAt: token.expiresAt,
    message:
      enrollmentMode === 'FULLY_MANAGED'
        ? 'One-time enrollment token created for a fully managed device. On the factory-reset phone, tap the welcome screen six times to open QR provisioning and scan this code. Then click "Check enrollment".'
        : 'One-time work-profile enrollment created. No factory reset needed: on the phone, install "Android Device Policy" from Google Play, open it, and scan this QR code (or enter the code / open the enrollment link on the phone). Then click "Check enrollment".',
    device: { ...updated, enrollmentQrData: undefined, enrollmentTokenValue: undefined },
  };
}

export async function fetchLiveDeviceStatus(deviceId, req) {
  const device = await loadDeviceForSync(deviceId);
  if (device.archivedAt) throw new AppError(409, 'DEVICE_ARCHIVED', 'Retired devices have no live status.');
  const provider = getProviderForDevice(device);
  const config = await providerConfigFor(provider);

  if (provider.key === 'UNMANAGED') {
    return {
      providerConfigured: false,
      simulated: false,
      connectionStatus: device.connectionStatus,
      enrollmentStatus: device.enrollmentStatus,
      message: 'Unmanaged devices cannot report live status.',
    };
  }
  if (!provider.isConfigured(config)) {
    throw new ProviderNotConfiguredError(
      provider.key === 'ANDROID_MANAGEMENT'
        ? 'Android Enterprise is not configured. Complete provider setup in Settings.'
        : 'The provider is not configured.',
    );
  }
  if (!provider.isDemo && !device.providerDeviceName) {
    throw new AppError(409, 'NOT_ENROLLED', 'This device is not enrolled with Android Enterprise yet.');
  }

  const snapshot = await provider.getDeviceStatus(device, config);
  let data = snapshot.found ? applyRemoteSnapshot(device, snapshot) : {};
  if (provider.isDemo) {
    data = {
      ...data,
      connectionStatus: device.connectionStatus,
      enrollmentStatus: device.enrollmentStatus,
      lastSyncAt: device.lastSyncAt,
      lastStatusReportAt: device.lastStatusReportAt,
    };
  }
  if (Object.keys(data).length > 0) {
    await prisma.device.update({ where: { id: device.id }, data });
  }
  const policyUpdated = provider.isDemo ? false : await confirmPolicyFromSnapshot(device, snapshot);

  await writeAudit({
    adminId: req?.admin?.id,
    action: 'DEVICE_STATUS_REFRESH',
    entityType: 'device',
    entityId: device.id,
    description: `Live status checked for ${device.deviceCode}: ${data.connectionStatus || device.connectionStatus}.`,
    metadata: {
      deviceCode: device.deviceCode,
      provider: device.managementProvider,
      connectionStatus: data.connectionStatus || device.connectionStatus,
      enrollmentStatus: data.enrollmentStatus || device.enrollmentStatus,
      appliedPolicyVersion: snapshot.appliedPolicyVersion ?? null,
      policyUpdated,
    },
    req,
  });

  return {
    providerConfigured: true,
    simulated: Boolean(provider.isDemo),
    connectionStatus: data.connectionStatus || device.connectionStatus,
    enrollmentStatus: data.enrollmentStatus || device.enrollmentStatus,
    lastSyncAt: data.lastSyncAt ?? device.lastSyncAt,
    lastStatusReportAt: data.lastStatusReportAt ?? device.lastStatusReportAt,
    appliedPolicyName: snapshot.appliedPolicyName ?? null,
    appliedPolicyVersion: snapshot.appliedPolicyVersion ?? null,
    policyCompliant: snapshot.policyCompliant ?? null,
    policyUpdated,
    message: policyUpdated
      ? 'Device status refreshed. The phone has applied the latest published policy, so the policy is now marked Applied.'
      : snapshotMessage(snapshot),
  };
}
