/**
 * Provider contract for device management adapters.
 *
 * Every adapter (Android Enterprise / Android Management API, a future EMM
 * adapter, or the clearly-labelled DEMO adapter) implements this interface.
 * Routes and services only talk to this contract, never directly to a vendor
 * API, so adding another approved EMM provider does not require rewriting PRMS.
 *
 * Result shape for syncPolicy():
 *   {
 *     syncStatus: 'SYNCED' | 'PENDING' | 'FAILED' | 'NOT_CONFIGURED' | 'DEMO_SIMULATED',
 *     appliedVersion: number | null,
 *     providerPolicyName: string | null,
 *     providerPolicyVersion: string | null,
 *     message: string,
 *     deviceUpdates?: { connectionStatus?, lastSyncAt?, lastStatusReportAt?, ... }
 *   }
 *
 * A policy may only be reported as SYNCED when the real provider confirms it.
 * DEMO_SIMULATED is a distinct status and is never presented as real control.
 */
export class DeviceManagementProvider {
  constructor({ key, label, isDemo = false, capabilities = {} }) {
    this.key = key;
    this.label = label;
    this.isDemo = isDemo;
    this.capabilities = {
      enrollment: false,
      applicationAllowlist: false,
      applicationBlocking: false,
      managedConfiguration: false,
      policySync: false,
      statusReporting: false,
      ...capabilities,
    };
  }

  /** @returns {boolean} whether the provided server-side config is complete. */
  isConfigured() {
    throw new Error('isConfigured() must be implemented by the provider adapter.');
  }

  /** Verify server-side credentials with the provider. */
  async verifyConfiguration() {
    throw new Error('verifyConfiguration() must be implemented by the provider adapter.');
  }

  /** Publish the policy and ask the device to synchronize; inspect confirmation. */
  async syncPolicy() {
    throw new Error('syncPolicy() must be implemented by the provider adapter.');
  }

  /** Create an enrollment token / QR payload for a device. */
  async createEnrollmentToken() {
    throw new Error('createEnrollmentToken() must be implemented by the provider adapter.');
  }

  /** Refresh enrollment and device status from the provider. */
  async getDeviceStatus() {
    throw new Error('getDeviceStatus() must be implemented by the provider adapter.');
  }

  async refreshEnrollment() {
    throw new Error('refreshEnrollment() must be implemented by the provider adapter.');
  }

  /** Adapter-specific methods should never send device data anywhere except the provider. */
  getPublicInfo() {
    return {
      key: this.key,
      label: this.label,
      isDemo: this.isDemo,
      capabilities: this.capabilities,
    };
  }
}
