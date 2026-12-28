import { DeviceManagementProvider } from './provider.interface.js';
import { ProviderNotConfiguredError } from '../../lib/errors.js';

/**
 * DEMO PROVIDER — no connection to any phone.
 *
 * This adapter lets the application be demonstrated and tested without Google
 * approval or real devices. It deliberately uses the DEMO_SIMULATED sync status
 * and DEMO labels so its results can never be mistaken for real device control.
 */
export class DemoProvider extends DeviceManagementProvider {
  constructor() {
    super({
      key: 'DEMO',
      label: 'Demo Provider (simulation only — no device control)',
      isDemo: true,
      capabilities: {
        enrollment: false,
        applicationAllowlist: false,
        applicationBlocking: false,
        managedConfiguration: false,
        policySync: false,
        statusReporting: false,
        simulated: true,
      },
    });
  }

  isConfigured() {
    return true;
  }

  async verifyConfiguration() {
    return { ok: true, message: 'Demo provider is always available. It does not control real devices.' };
  }

  assertDemoDevice(device) {
    if (device.managementProvider !== 'DEMO') {
      throw new ProviderNotConfiguredError(
        'This device is not registered with the demo provider. Sync it with its own provider instead.',
      );
    }
  }

  async syncPolicy(device, devicePolicy) {
    this.assertDemoDevice(device);
    return {
      syncStatus: 'DEMO_SIMULATED',
      appliedVersion: devicePolicy.desiredVersion,
      providerPolicyName: `demo://policies/${devicePolicy.policyId}`,
      providerPolicyVersion: String(devicePolicy.desiredVersion),
      message:
        'DEMO ONLY: no command was sent to a real phone. This result is a local simulation and does not mean the app restrictions are active on any device.',
    };
  }

  async createEnrollmentToken(device) {
    this.assertDemoDevice(device);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    return {
      simulated: true,
      tokenName: `demo://enrollment-tokens/${device.id}`,
      qrCode: null,
      expiresAt,
      message: 'DEMO ONLY: simulated enrollment. No real enrollment token was created.',
    };
  }

  async refreshEnrollment(device) {
    this.assertDemoDevice(device);
    const enrolled = device.enrollmentStatus === 'ENROLLED';
    return {
      simulated: true,
      found: enrolled,
      deviceName: device.providerDeviceName || (enrolled ? `demo://devices/${device.id}` : null),
      enrollmentStatus: enrolled ? 'ENROLLED' : 'NOT_ENROLLED',
      connectionStatus: enrolled ? device.connectionStatus : 'UNKNOWN',
      lastSyncAt: device.lastSyncAt,
      lastStatusReportAt: device.lastStatusReportAt,
      message: enrolled
        ? 'DEMO ONLY: this device is marked enrolled in the local simulation.'
        : 'DEMO ONLY: device is not marked enrolled in the simulation yet.',
    };
  }

  async getDeviceStatus(device) {
    this.assertDemoDevice(device);
    return {
      simulated: true,
      found: device.enrollmentStatus === 'ENROLLED',
      enrollmentStatus: device.enrollmentStatus,
      connectionStatus: device.connectionStatus,
      lastSyncAt: device.lastSyncAt,
      lastStatusReportAt: device.lastStatusReportAt,
      message: 'DEMO ONLY: status comes from local demo data, not from a phone.',
    };
  }
}
