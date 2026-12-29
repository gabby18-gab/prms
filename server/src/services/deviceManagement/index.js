import { env } from '../../config/env.js';
import { ProviderNotConfiguredError } from '../../lib/errors.js';
import { DeviceManagementProvider } from './provider.interface.js';
import { DemoProvider } from './demo.provider.js';
import { AndroidEnterpriseProvider } from './androidEnterprise.provider.js';

/**
 * Fallback adapter for devices registered while no provider was active.
 * It never claims success and cannot enroll or synchronize anything.
 */
class UnmanagedProvider extends DeviceManagementProvider {
  constructor() {
    super({
      key: 'UNMANAGED',
      label: 'Unmanaged (no device management provider)',
      isDemo: false,
      capabilities: {},
    });
  }

  isConfigured() {
    return false;
  }

  async verifyConfiguration() {
    return { ok: false, message: 'No provider is configured for unmanaged devices.' };
  }

  async syncPolicy() {
    return {
      syncStatus: 'NOT_CONFIGURED',
      appliedVersion: null,
      providerPolicyName: null,
      providerPolicyVersion: null,
      message: 'This device was registered without a management provider and cannot receive app restrictions.',
    };
  }

  async createEnrollmentToken() {
    throw new ProviderNotConfiguredError(
      'This device is unmanaged. Register the device while Android Enterprise mode is active to enroll it.',
    );
  }

  async refreshEnrollment(device) {
    return {
      found: false,
      enrollmentStatus: 'NOT_ENROLLED',
      message: 'Unmanaged devices have no enrollment workflow.',
    };
  }

  async getDeviceStatus(device) {
    return {
      found: false,
      enrollmentStatus: device.enrollmentStatus,
      connectionStatus: device.connectionStatus,
      message: 'Unmanaged devices cannot report status.',
    };
  }
}

export const demoProvider = new DemoProvider();
export const androidProvider = new AndroidEnterpriseProvider({
  onlineThresholdMinutes: env.onlineThresholdMinutes,
});
export const unmanagedProvider = new UnmanagedProvider();

const providers = new Map([
  ['DEMO', demoProvider],
  ['ANDROID_MANAGEMENT', androidProvider],
  ['UNMANAGED', unmanagedProvider],
]);

export function getProviderByKey(key) {
  return providers.get(key) || unmanagedProvider;
}

/**
 * A device is always handled by the provider it was registered with. Switching
 * the shop's active provider only affects newly registered devices.
 */
export function getProviderForDevice(device) {
  return getProviderByKey(device.managementProvider);
}

export function listProviders() {
  return [...providers.values()]
    .filter((provider) => !provider.isDemo || env.enableDemoMode)
    .map((provider) => provider.getPublicInfo());
}
