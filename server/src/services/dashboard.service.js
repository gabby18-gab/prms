import { prisma } from '../lib/prisma.js';
import { getProviderSummary } from './providerConfig.service.js';
import { listRentals } from './rental.service.js';

/**
 * Builds dashboard metrics from live database rows. Nothing here is hardcoded:
 * every count reflects the current PostgreSQL state.
 */
export async function getDashboard() {
  const [devices, policies, assignedPolicies, recentActivities, provider, rentals] = await Promise.all([
    prisma.device.findMany({
      where: { archivedAt: null },
      select: {
        id: true,
        deviceCode: true,
        name: true,
        model: true,
        androidVersion: true,
        managementProvider: true,
        enrollmentStatus: true,
        connectionStatus: true,
        availability: true,
        lastSyncAt: true,
        lastStatusReportAt: true,
        devicePolicy: {
          select: {
            syncStatus: true,
            desiredVersion: true,
            appliedVersion: true,
            lastAttemptAt: true,
            lastSyncedAt: true,
            syncMessage: true,
            policy: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { deviceCode: 'asc' },
    }),
    prisma.appPolicy.findMany({
      select: {
        id: true,
        name: true,
        version: true,
        strictAllowlist: true,
        applications: { select: { access: true } },
      },
    }),
    prisma.devicePolicy.findMany({
      where: { device: { archivedAt: null } },
      select: { policyId: true, syncStatus: true },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      include: { admin: { select: { id: true, name: true } } },
    }),
    getProviderSummary(),
    listRentals({}),
  ]);

  const count = (predicate) => devices.filter(predicate).length;
  const activePolicyIds = new Set(assignedPolicies.map((entry) => entry.policyId));
  const activePolicies = policies.filter((policy) => activePolicyIds.has(policy.id));
  const blockedRules = activePolicies.reduce(
    (sum, policy) => sum + policy.applications.filter((app) => app.access === 'BLOCKED').length,
    0,
  );
  const allowedRules = activePolicies.reduce(
    (sum, policy) => sum + policy.applications.filter((app) => app.access === 'ALLOWED').length,
    0,
  );

  const syncCount = (status) => count((device) => device.devicePolicy?.syncStatus === status);
  const pendingPolicyUpdates = syncCount('PENDING');
  const failedPolicyUpdates = syncCount('FAILED');
  const notConfiguredPolicies = syncCount('NOT_CONFIGURED');
  const demoSimulatedPolicies = syncCount('DEMO_SIMULATED');
  const syncedPolicies = syncCount('SYNCED');

  const activeRentals = rentals.items.filter((rental) => ['RENTED', 'MAINTENANCE'].includes(rental.status));
  const now = new Date();
  const overdueRentals = activeRentals.filter(
    (rental) => rental.status === 'RENTED' && new Date(rental.expectedReturnDate).getTime() < now.getTime(),
  );

  const priority = { FAILED: 0, PENDING: 1, NOT_CONFIGURED: 2 };
  const attention = devices
    .map((device) => {
      const issues = [];
      if (device.enrollmentStatus !== 'ENROLLED') issues.push('Not enrolled');
      if (device.connectionStatus === 'OFFLINE') issues.push('Offline');
      if (device.connectionStatus === 'UNKNOWN') issues.push('Connection unknown');
      if (device.devicePolicy?.syncStatus === 'FAILED') issues.push('Policy sync failed');
      if (device.devicePolicy?.syncStatus === 'PENDING') issues.push('Policy update pending');
      if (device.devicePolicy?.syncStatus === 'NOT_CONFIGURED') issues.push('Policy not configured');
      return {
        id: device.id,
        deviceCode: device.deviceCode,
        name: device.name,
        model: device.model,
        enrollmentStatus: device.enrollmentStatus,
        connectionStatus: device.connectionStatus,
        managementProvider: device.managementProvider,
        syncStatus: device.devicePolicy?.syncStatus || null,
        policyName: device.devicePolicy?.policy?.name || null,
        issues,
      };
    })
    .filter((device) => device.issues.length > 0)
    .sort((a, b) => {
      const pa = a.syncStatus && priority[a.syncStatus] !== undefined ? priority[a.syncStatus] : 3;
      const pb = b.syncStatus && priority[b.syncStatus] !== undefined ? priority[b.syncStatus] : 3;
      return pa - pb || a.deviceCode.localeCompare(b.deviceCode);
    })
    .slice(0, 6);

  return {
    generatedAt: new Date(),
    stats: {
      totalDevices: devices.length,
      onlineDevices: count((device) => device.connectionStatus === 'ONLINE'),
      offlineDevices: count((device) => device.connectionStatus === 'OFFLINE'),
      unknownConnectionDevices: count((device) => device.connectionStatus === 'UNKNOWN'),
      enrolledDevices: count((device) => device.enrollmentStatus === 'ENROLLED'),
      pendingPolicyUpdates,
      failedPolicyUpdates,
      notConfiguredPolicies,
      demoSimulatedPolicies,
      syncedPolicies,
      activeRestrictions: blockedRules,
      activeAllowedRules: allowedRules,
      activePolicies: activePolicyIds.size,
      totalPolicies: policies.length,
      activeRentals: activeRentals.length,
      overdueRentals: overdueRentals.length,
    },
    availability: {
      available: count((device) => device.availability === 'AVAILABLE'),
      rented: count((device) => device.availability === 'RENTED'),
      maintenance: count((device) => device.availability === 'MAINTENANCE'),
    },
    provider: {
      activeProvider: provider.activeProvider,
      isDemo: provider.activeProvider === 'DEMO',
      androidConfigured: provider.android.configured,
      androidEnterpriseName: provider.android.enterpriseName,
      androidLastError: provider.android.lastError,
    },
    attention,
    recentActivities,
    overdueRentals: overdueRentals.slice(0, 5),
  };
}
