import { prisma } from '../lib/prisma.js';
import { writeAudit } from '../lib/audit.js';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import { assignPolicyToDevices } from './policy.service.js';

const groupInclude = {
  policy: { select: { id: true, name: true, version: true, strictAllowlist: true } },
  members: {
    include: {
      device: {
        select: {
          id: true,
          deviceCode: true,
          name: true,
          model: true,
          androidVersion: true,
          enrollmentStatus: true,
          connectionStatus: true,
          availability: true,
          managementProvider: true,
          archivedAt: true,
          devicePolicy: { select: { syncStatus: true, policyId: true } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
};

function serializeGroup(group) {
  const members = (group.members || [])
    .filter((membership) => !membership.device.archivedAt)
    .map((membership) => ({
      id: membership.device.id,
      deviceCode: membership.device.deviceCode,
      name: membership.device.name,
      model: membership.device.model,
      androidVersion: membership.device.androidVersion,
      enrollmentStatus: membership.device.enrollmentStatus,
      connectionStatus: membership.device.connectionStatus,
      availability: membership.device.availability,
      managementProvider: membership.device.managementProvider,
      policySyncStatus: membership.device.devicePolicy?.syncStatus || null,
      addedAt: membership.createdAt,
    }));

  return {
    id: group.id,
    name: group.name,
    description: group.description,
    policyId: group.policyId,
    policy: group.policy || null,
    members,
    memberCount: members.length,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}

async function fetchGroup(id) {
  const group = await prisma.deviceGroup.findUnique({ where: { id }, include: groupInclude });
  if (!group) throw new NotFoundError('Device group');
  return group;
}

async function assertGroupNameAvailable(name, excludeId = null) {
  const duplicate = await prisma.deviceGroup.findFirst({
    where: { name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (duplicate) throw new ConflictError('A device group with this name already exists.');
}

async function validateAssignableDevices(deviceIds) {
  const unique = [...new Set(deviceIds)];
  if (unique.length === 0) return [];
  const devices = await prisma.device.findMany({
    where: { id: { in: unique } },
    select: { id: true, archivedAt: true, deviceCode: true },
  });
  if (devices.length !== unique.length) throw new NotFoundError('One or more selected devices');
  const archived = devices.find((device) => device.archivedAt);
  if (archived) throw new ConflictError(`Device ${archived.deviceCode} is retired and cannot be added to a group.`);
  return unique;
}

export async function listGroups() {
  const groups = await prisma.deviceGroup.findMany({
    include: groupInclude,
    orderBy: { name: 'asc' },
  });
  return { items: groups.map(serializeGroup), total: groups.length };
}

export async function getGroupById(id) {
  return serializeGroup(await fetchGroup(id));
}

export async function createGroup(input, req) {
  const name = input.name.trim();
  await assertGroupNameAvailable(name);
  const deviceIds = await validateAssignableDevices(input.deviceIds || []);

  if (input.policyId) {
    const policy = await prisma.appPolicy.findUnique({ where: { id: input.policyId }, select: { id: true } });
    if (!policy) throw new NotFoundError('Policy');
  }

  const group = await prisma.$transaction(async (tx) => {
    const created = await tx.deviceGroup.create({
      data: {
        name,
        description: input.description?.trim() || null,
        policyId: input.policyId || null,
      },
    });
    if (deviceIds.length > 0) {
      await tx.deviceGroupMember.createMany({
        data: deviceIds.map((deviceId) => ({ groupId: created.id, deviceId })),
        skipDuplicates: true,
      });
    }
    return tx.deviceGroup.findUnique({ where: { id: created.id }, include: groupInclude });
  });

  await writeAudit({
    adminId: req.admin.id,
    action: 'GROUP_CREATED',
    entityType: 'device_group',
    entityId: group.id,
    description: `Created device group "${group.name}" with ${deviceIds.length} member(s).`,
    metadata: { groupId: group.id, name: group.name, deviceIds },
    req,
  });

  if (input.policyId) {
    await assignPolicyToDevices(
      input.policyId,
      { groupIds: [group.id], syncNow: Boolean(input.syncNow) },
      req,
    );
  }

  return getGroupById(group.id);
}

export async function updateGroup(id, input, req) {
  const existing = await fetchGroup(id);
  const name = input.name !== undefined ? input.name.trim() : existing.name;
  if (name.toLowerCase() !== existing.name.toLowerCase()) await assertGroupNameAvailable(name, id);

  const existingMemberIds = existing.members.filter((m) => !m.device.archivedAt).map((m) => m.deviceId);
  const nextMemberIds =
    input.deviceIds !== undefined ? await validateAssignableDevices(input.deviceIds) : existingMemberIds;

  const addedIds = nextMemberIds.filter((deviceId) => !existingMemberIds.includes(deviceId));
  const removedIds = existingMemberIds.filter((deviceId) => !nextMemberIds.includes(deviceId));

  const policyProvided = input.policyId !== undefined;
  const nextPolicyId = policyProvided ? input.policyId || null : existing.policyId;
  if (policyProvided && nextPolicyId) {
    const policy = await prisma.appPolicy.findUnique({ where: { id: nextPolicyId }, select: { id: true } });
    if (!policy) throw new NotFoundError('Policy');
  }
  const policyChanged = policyProvided && nextPolicyId !== existing.policyId;

  await prisma.$transaction(async (tx) => {
    await tx.deviceGroup.update({
      where: { id },
      data: {
        name,
        description: input.description !== undefined ? input.description?.trim() || null : existing.description,
        ...(policyProvided ? { policyId: nextPolicyId } : {}),
      },
    });
    if (removedIds.length > 0) {
      await tx.deviceGroupMember.deleteMany({ where: { groupId: id, deviceId: { in: removedIds } } });
    }
    if (addedIds.length > 0) {
      await tx.deviceGroupMember.createMany({
        data: addedIds.map((deviceId) => ({ groupId: id, deviceId })),
        skipDuplicates: true,
      });
    }
  });

  await writeAudit({
    adminId: req.admin.id,
    action: 'GROUP_UPDATED',
    entityType: 'device_group',
    entityId: id,
    description: `Updated device group "${name}" (${addedIds.length} added, ${removedIds.length} removed).`,
    metadata: { groupId: id, addedIds, removedIds, policyId: nextPolicyId },
    req,
  });

  const shouldReapply =
    nextPolicyId && (policyChanged || addedIds.length > 0 || (input.syncNow && policyProvided)) ? true : false;

  if (shouldReapply) {
    await assignPolicyToDevices(nextPolicyId, { groupIds: [id], syncNow: Boolean(input.syncNow) }, req);
  }

  return getGroupById(id);
}

export async function deleteGroup(id, req) {
  const existing = await fetchGroup(id);
  await prisma.deviceGroup.delete({ where: { id } });
  await writeAudit({
    adminId: req.admin.id,
    action: 'GROUP_DELETED',
    entityType: 'device_group',
    entityId: id,
    description: `Deleted device group "${existing.name}". Member devices and policies were not removed.`,
    metadata: { groupId: id, name: existing.name },
    req,
  });
  return { id, deleted: true };
}
