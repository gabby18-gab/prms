import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { writeAudit } from '../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { serializePolicy } from '../lib/serializers.js';
import { syncDevices } from './sync.service.js';

const policyInclude = {
  applications: { include: { application: true } },
  groups: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
  devices: {
    select: {
      deviceId: true,
      syncStatus: true,
      desiredVersion: true,
      appliedVersion: true,
      device: { select: { id: true, deviceCode: true, name: true, archivedAt: true, enrollmentStatus: true } },
    },
  },
  createdBy: { select: { id: true, name: true } },
};

function decoratePolicy(policy) {
  const serialized = serializePolicy(policy);
  const allowed = serialized.applications.filter((a) => a.access === 'ALLOWED').length;
  const blocked = serialized.applications.filter((a) => a.access === 'BLOCKED').length;
  const activeAssignments = (policy.devices || []).filter((dp) => !dp.device?.archivedAt);

  return {
    ...serialized,
    createdBy: policy.createdBy || null,
    stats: {
      allowedCount: allowed,
      blockedCount: blocked,
      assignedDeviceCount: activeAssignments.length,
      assignedGroupCount: (policy.groups || []).length,
    },
    groups: policy.groups || [],
    assignedDevices: activeAssignments.map((dp) => ({
      id: dp.device.id,
      deviceCode: dp.device.deviceCode,
      name: dp.device.name,
      syncStatus: dp.syncStatus,
      desiredVersion: dp.desiredVersion,
      appliedVersion: dp.appliedVersion,
      deviceArchived: Boolean(dp.device.archivedAt),
    })),
  };
}

async function fetchPolicy(id) {
  const policy = await prisma.appPolicy.findUnique({ where: { id }, include: policyInclude });
  if (!policy) throw new NotFoundError('Policy');
  return policy;
}

export async function listPolicies() {
  const policies = await prisma.appPolicy.findMany({ include: policyInclude, orderBy: { updatedAt: 'desc' } });
  return { items: policies.map(decoratePolicy), total: policies.length };
}

export async function getPolicyById(id) {
  return decoratePolicy(await fetchPolicy(id));
}

function managedConfigValue(entry) {
  if (entry.access !== 'ALLOWED' || !entry.managedConfiguration) return Prisma.DbNull;
  return entry.managedConfiguration;
}

async function replacePolicyApplications(tx, policyId, entries, { allowCatalogNameLookup = false } = {}) {
  await tx.policyApplication.deleteMany({ where: { policyId } });
  for (const entry of entries) {
    const existingApp = await tx.application.findUnique({ where: { packageName: entry.packageName } });
    let app = existingApp;
    if (!app) {
      if (allowCatalogNameLookup || !entry.appName) {
        throw new ValidationError('Application name is required for a new package.', {
          applications: `Application "${entry.packageName}" is not in the catalog yet. Provide its display name.`,
        });
      }
      app = await tx.application.create({
        data: {
          packageName: entry.packageName,
          appName: entry.appName.trim(),
          category: entry.category?.trim() || null,
        },
      });
    } else if (entry.appName && entry.appName.trim() && entry.appName.trim() !== app.appName) {
      app = await tx.application.update({
        where: { id: app.id },
        data: { appName: entry.appName.trim(), ...(entry.category !== undefined ? { category: entry.category?.trim() || null } : {}) },
      });
    }

    await tx.policyApplication.create({
      data: {
        policyId,
        applicationId: app.id,
        access: entry.access,
        managedConfiguration: managedConfigValue(entry),
      },
    });
  }
}

export async function createPolicy(input, req) {
  const existing = await prisma.appPolicy.findFirst({
    where: { name: { equals: input.name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (existing) throw new ConflictError('A policy with this name already exists.');

  const policy = await prisma.$transaction(async (tx) => {
    const created = await tx.appPolicy.create({
      data: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        strictAllowlist: input.strictAllowlist ?? true,
        version: 1,
        createdById: req.admin.id,
      },
    });
    await replacePolicyApplications(tx, created.id, input.applications || []);
    return tx.appPolicy.findUnique({ where: { id: created.id }, include: policyInclude });
  });

  const blocked = (input.applications || []).filter((a) => a.access === 'BLOCKED').length;
  const allowed = (input.applications || []).filter((a) => a.access === 'ALLOWED').length;
  await writeAudit({
    adminId: req.admin.id,
    action: 'POLICY_CREATED',
    entityType: 'policy',
    entityId: policy.id,
    description: `Created application policy "${policy.name}" (${blocked} blocked, ${allowed} allowed).`,
    metadata: { policyId: policy.id, name: policy.name, version: policy.version, blocked, allowed, strictAllowlist: policy.strictAllowlist },
    req,
  });

  return decoratePolicy(policy);
}

export async function updatePolicy(id, input, req) {
  const existing = await fetchPolicy(id);

  if (input.name && input.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
    const duplicate = await prisma.appPolicy.findFirst({
      where: { name: { equals: input.name, mode: 'insensitive' }, id: { not: id } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError('A policy with this name already exists.');
  }

  const newVersion = existing.version + 1;
  await prisma.$transaction(async (tx) => {
    await tx.appPolicy.update({
      where: { id },
      data: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        strictAllowlist: input.strictAllowlist ?? existing.strictAllowlist,
        version: newVersion,
      },
    });
    await replacePolicyApplications(tx, id, input.applications || []);

    // Every assigned device now has an outdated policy. Unmanaged devices
    // remain NOT_CONFIGURED; managed devices become PENDING until synchronized.
    const assignments = await tx.devicePolicy.findMany({
      where: { policyId: id },
      include: { device: { select: { managementProvider: true, archivedAt: true } } },
    });
    for (const assignment of assignments) {
      if (assignment.device.archivedAt) continue;
      const notConfigured = assignment.device.managementProvider === 'UNMANAGED';
      // A device whose provider is not configured (or that is unmanaged) cannot
      // be "pending" anything: keep NOT_CONFIGURED until the provider works.
      const staysNotConfigured = notConfigured || assignment.syncStatus === 'NOT_CONFIGURED';
      await tx.devicePolicy.update({
        where: { id: assignment.id },
        data: {
          desiredVersion: newVersion,
          // The desired policy has not been published yet. Clearing the remote
          // version prevents a status refresh from "confirming" the old remote
          // policy as if it were the new desired version.
          providerPolicyVersion: null,
          syncStatus: staysNotConfigured ? 'NOT_CONFIGURED' : 'PENDING',
          syncMessage: notConfigured
            ? 'This device is unmanaged and cannot receive the updated policy.'
            : staysNotConfigured
              ? `Policy updated to version ${newVersion}, but the device management provider is not configured yet, so it cannot be synchronized.`
              : `Policy updated to version ${newVersion}. Synchronization is required to apply the changes.`,
        },
      });
    }
  });

  const policy = await fetchPolicy(id);
  const blocked = (input.applications || []).filter((a) => a.access === 'BLOCKED').length;
  const allowed = (input.applications || []).filter((a) => a.access === 'ALLOWED').length;
  await writeAudit({
    adminId: req.admin.id,
    action: 'POLICY_UPDATED',
    entityType: 'policy',
    entityId: id,
    description: `Updated application policy "${policy.name}" to version ${newVersion} (${blocked} blocked, ${allowed} allowed).`,
    metadata: { policyId: id, name: policy.name, previousVersion: existing.version, version: newVersion, blocked, allowed },
    req,
  });

  return decoratePolicy(policy);
}

export async function deletePolicy(id, req) {
  const policy = await fetchPolicy(id);
  const activeDeviceCount = policy.devices.filter((dp) => !dp.device?.archivedAt).length;
  if (activeDeviceCount > 0 || policy.groups.length > 0) {
    throw new ConflictError(
      `Policy "${policy.name}" is still assigned to ${activeDeviceCount} device(s) and ${policy.groups.length} group(s). Unassign it before deleting.`,
    );
  }
  await prisma.appPolicy.delete({ where: { id } });
  await writeAudit({
    adminId: req.admin.id,
    action: 'POLICY_DELETED',
    entityType: 'policy',
    entityId: id,
    description: `Deleted application policy "${policy.name}".`,
    metadata: { policyId: id, name: policy.name, version: policy.version },
    req,
  });
  return { id, deleted: true };
}

/**
 * Assigns a policy to explicit devices and/or groups. A group assignment sets
 * the group's default policy and cascades to every active member device.
 */
export async function assignPolicyToDevices(policyId, { deviceIds = [], groupIds = [], syncNow = false } = {}, req) {
  const policy = await prisma.appPolicy.findUnique({ where: { id: policyId } });
  if (!policy) throw new NotFoundError('Policy');

  const uniqueDeviceIds = [...new Set(deviceIds)];
  const uniqueGroupIds = [...new Set(groupIds)];
  if (uniqueDeviceIds.length === 0 && uniqueGroupIds.length === 0) {
    throw new ValidationError('Select at least one device or group to assign this policy to.', {
      targets: 'Choose one or more devices or groups.',
    });
  }

  const groups = uniqueGroupIds.length
    ? await prisma.deviceGroup.findMany({
        where: { id: { in: uniqueGroupIds } },
        select: {
          id: true,
          name: true,
          members: {
            select: {
              device: { select: { id: true, managementProvider: true, archivedAt: true, deviceCode: true, name: true } },
            },
          },
        },
      })
    : [];
  if (groups.length !== uniqueGroupIds.length) {
    throw new NotFoundError('One or more selected groups');
  }

  const groupDevices = groups.flatMap((group) => group.members.map((member) => member.device)).filter((d) => !d.archivedAt);
  const explicitDevices = uniqueDeviceIds.length
    ? await prisma.device.findMany({
        where: { id: { in: uniqueDeviceIds } },
        select: { id: true, managementProvider: true, archivedAt: true, deviceCode: true, name: true },
      })
    : [];
  if (explicitDevices.length !== uniqueDeviceIds.length) {
    throw new NotFoundError('One or more selected devices');
  }
  const archivedExplicit = explicitDevices.find((d) => d.archivedAt);
  if (archivedExplicit) {
    throw new ConflictError(`Device ${archivedExplicit.deviceCode} is retired and cannot receive policies.`);
  }

  const targets = [...new Map([...explicitDevices, ...groupDevices].map((d) => [d.id, d])).values()];
  const targetIds = targets.map((d) => d.id);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    for (const group of groups) {
      await tx.deviceGroup.update({ where: { id: group.id }, data: { policyId: policy.id } });
    }
    for (const target of targets) {
      const existing = await tx.devicePolicy.findUnique({ where: { deviceId: target.id } });
      const samePolicy = existing?.policyId === policy.id;
      const notConfigured = target.managementProvider === 'UNMANAGED';
      const data = {
        policyId: policy.id,
        desiredVersion: policy.version,
        syncStatus: notConfigured ? 'NOT_CONFIGURED' : 'PENDING',
        syncMessage: notConfigured
          ? 'This device is unmanaged and cannot receive policies.'
          : `Policy "${policy.name}" (version ${policy.version}) assigned. Synchronization is required.`,
        ...(samePolicy
          ? {}
          : {
              appliedVersion: null,
              providerPolicyName: null,
              providerPolicyVersion: null,
              lastSyncedAt: null,
              lastAttemptAt: null,
            }),
      };
      await tx.devicePolicy.upsert({
        where: { deviceId: target.id },
        update: data,
        create: { deviceId: target.id, ...data },
      });
    }
  });

  await writeAudit({
    adminId: req.admin.id,
    action: 'POLICY_ASSIGNED',
    entityType: 'policy',
    entityId: policy.id,
    description: `Assigned policy "${policy.name}" (v${policy.version}) to ${targetIds.length} device(s) and ${groups.length} group(s).`,
    metadata: {
      policyId: policy.id,
      policyName: policy.name,
      version: policy.version,
      deviceIds: targetIds,
      groupIds: uniqueGroupIds,
      syncRequested: Boolean(syncNow),
      assignedAt: now,
    },
    req,
  });

  let syncResults = [];
  if (syncNow && targetIds.length > 0) {
    syncResults = await syncDevices(targetIds, req);
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    policyVersion: policy.version,
    deviceIds: targetIds,
    groupIds: uniqueGroupIds,
    syncRequested: Boolean(syncNow),
    syncResults,
  };
}

export async function unassignDevicePolicy(deviceId, req) {
  const device = await prisma.device.findUnique({
    where: { id: deviceId },
    select: { id: true, deviceCode: true, name: true, devicePolicy: { include: { policy: { select: { name: true } } } } },
  });
  if (!device) throw new NotFoundError('Device');
  if (!device.devicePolicy) return { removed: false, message: 'No policy is assigned to this device.' };

  await prisma.devicePolicy.delete({ where: { deviceId } });
  await writeAudit({
    adminId: req.admin.id,
    action: 'POLICY_UNASSIGNED',
    entityType: 'device',
    entityId: deviceId,
    description: `Removed policy "${device.devicePolicy.policy.name}" from ${device.deviceCode}.`,
    metadata: { deviceCode: device.deviceCode, policyId: device.devicePolicy.policyId },
    req,
  });
  return {
    removed: true,
    message:
      'Policy assignment removed in PRMS. A previously applied policy on a real Android device remains until another policy is synchronized to it.',
  };
}
