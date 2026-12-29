import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { writeAudit } from '../lib/audit.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { serializeDevice, serializePolicy } from '../lib/serializers.js';
import { getActiveProviderKey } from './providerConfig.service.js';

const listInclude = {
  devicePolicy: {
    include: { policy: { select: { id: true, name: true, version: true, strictAllowlist: true } } },
  },
  groups: { include: { group: { select: { id: true, name: true } } } },
  rentals: {
    where: { status: { in: ['RENTED', 'MAINTENANCE'] } },
    orderBy: { startDate: 'desc' },
    take: 1,
    select: { id: true, referenceNumber: true, status: true, expectedReturnDate: true, customerName: true },
  },
};

const detailInclude = {
  devicePolicy: {
    include: {
      policy: {
        include: {
          applications: { include: { application: true } },
          groups: { select: { id: true, name: true } },
        },
      },
    },
  },
  groups: {
    include: {
      group: {
        include: { policy: { select: { id: true, name: true } } },
      },
    },
  },
  rentals: {
    orderBy: { startDate: 'desc' },
    include: { createdBy: { select: { id: true, name: true } } },
  },
};

function detailShape(device, { includeQr = true } = {}) {
  const qrValid =
    includeQr &&
    device.enrollmentStatus === 'PENDING' &&
    device.enrollmentQrData &&
    device.enrollmentTokenExpiresAt &&
    new Date(device.enrollmentTokenExpiresAt).getTime() > Date.now();
  const base = serializeDevice(device, { includeQr: Boolean(qrValid) });
  if (!qrValid) {
    delete base.enrollmentQrData;
    delete base.enrollmentTokenValue;
  }

  const policy = device.devicePolicy
    ? {
        ...serializePolicy(device.devicePolicy.policy),
        assignment: {
          id: device.devicePolicy.id,
          desiredVersion: device.devicePolicy.desiredVersion,
          appliedVersion: device.devicePolicy.appliedVersion,
          syncStatus: device.devicePolicy.syncStatus,
          syncMessage: device.devicePolicy.syncMessage,
          lastAttemptAt: device.devicePolicy.lastAttemptAt,
          lastSyncedAt: device.devicePolicy.lastSyncedAt,
          providerPolicyName: device.devicePolicy.providerPolicyName,
          providerPolicyVersion: device.devicePolicy.providerPolicyVersion,
        },
      }
    : null;

  return {
    ...base,
    policy,
    groups: (device.groups || []).map((membership) => ({
      id: membership.group.id,
      name: membership.group.name,
      policy: membership.group.policy || null,
      addedAt: membership.createdAt,
    })),
  };
}

export async function listDevices(filters = {}) {
  const where = {};
  if (!filters.includeArchived) where.archivedAt = null;

  if (filters.provider) where.managementProvider = filters.provider;
  if (filters.enrollmentStatus) where.enrollmentStatus = filters.enrollmentStatus;
  if (filters.connectionStatus) where.connectionStatus = filters.connectionStatus;
  if (filters.availability) where.availability = filters.availability;

  if (filters.search) {
    const search = filters.search.trim();
    where.OR = [
      { deviceCode: { contains: search, mode: 'insensitive' } },
      { name: { contains: search, mode: 'insensitive' } },
      { model: { contains: search, mode: 'insensitive' } },
      { serialNumber: { contains: search, mode: 'insensitive' } },
    ];
  }

  const devices = await prisma.device.findMany({
    where,
    include: listInclude,
    orderBy: [{ archivedAt: 'asc' }, { deviceCode: 'asc' }],
  });

  return {
    items: devices.map((device) => serializeDevice(device)),
    total: devices.length,
  };
}

export async function getDeviceById(id) {
  const device = await prisma.device.findUnique({ where: { id }, include: detailInclude });
  if (!device) throw new NotFoundError('Device');
  return detailShape(device);
}

export async function nextDeviceCode() {
  const rows = await prisma.device.findMany({
    where: { deviceCode: { startsWith: 'PHONE-' } },
    select: { deviceCode: true },
  });
  let max = 0;
  for (const row of rows) {
    const match = /^PHONE-(\d+)$/.exec(row.deviceCode);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `PHONE-${String(max + 1).padStart(3, '0')}`;
}

function uniqueConflictMessage(error) {
  const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : String(error.meta?.target || '');
  if (target.includes('serial')) return 'A device with this serial number already exists.';
  if (target.includes('device_code') || target.includes('deviceCode')) return 'This device code is already in use.';
  return 'A device with one of these unique values already exists.';
}

export async function createDevice(input, req) {
  const activeProvider = await getActiveProviderKey();
  // Android Enterprise is the only real provider. DEMO is selectable only when
  // the operator explicitly enabled the optional simulation mode.
  const managementProvider = activeProvider === 'DEMO' && env.enableDemoMode ? 'DEMO' : 'ANDROID_MANAGEMENT';
  const requestedCode = input.deviceCode ? input.deviceCode.trim().toUpperCase() : null;

  if (input.serialNumber) {
    const existingSerial = await prisma.device.findUnique({ where: { serialNumber: input.serialNumber } });
    if (existingSerial) throw new ConflictError('A device with this serial number already exists.');
  }

  let device = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const deviceCode = requestedCode || (await nextDeviceCode());
    try {
      device = await prisma.device.create({
        data: {
          deviceCode,
          name: input.name.trim(),
          model: input.model.trim(),
          androidVersion: input.androidVersion.trim(),
          serialNumber: input.serialNumber?.trim() || null,
          notes: input.notes?.trim() || null,
          managementProvider,
          enrollmentStatus: 'NOT_ENROLLED',
          connectionStatus: 'UNKNOWN',
          availability: 'AVAILABLE',
        },
        include: listInclude,
      });
      break;
    } catch (error) {
      if (error.code === 'P2002' && !requestedCode) continue; // concurrent code generation — try the next code
      if (error.code === 'P2002') throw new ConflictError(uniqueConflictMessage(error));
      throw error;
    }
  }
  if (!device) throw new ConflictError('Could not allocate a unique device code. Try again.');

  await writeAudit({
    adminId: req.admin.id,
    action: 'DEVICE_REGISTERED',
    entityType: 'device',
    entityId: device.id,
    description: `Registered device ${device.deviceCode} (${device.name}, ${device.model}).`,
    metadata: {
      deviceCode: device.deviceCode,
      managementProvider: device.managementProvider,
      providerMode: activeProvider,
    },
    req,
  });

  return serializeDevice(device);
}

export async function updateDevice(id, input, req) {
  const existing = await prisma.device.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Device');
  if (existing.archivedAt) throw new AppError(409, 'DEVICE_ARCHIVED', 'Retired devices cannot be edited.');

  if (input.serialNumber) {
    const duplicate = await prisma.device.findFirst({
      where: { serialNumber: input.serialNumber, id: { not: id } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError('A device with this serial number already exists.');
  }

  const data = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.model !== undefined) data.model = input.model.trim();
  if (input.androidVersion !== undefined) data.androidVersion = input.androidVersion.trim();
  if (input.serialNumber !== undefined) data.serialNumber = input.serialNumber?.trim() || null;
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

  if (Object.keys(data).length === 0) {
    throw new ValidationError('No editable fields were provided.');
  }

  let device;
  try {
    device = await prisma.device.update({ where: { id }, data, include: listInclude });
  } catch (error) {
    if (error.code === 'P2002') throw new ConflictError(uniqueConflictMessage(error));
    throw error;
  }

  await writeAudit({
    adminId: req.admin.id,
    action: 'DEVICE_UPDATED',
    entityType: 'device',
    entityId: id,
    description: `Updated device ${device.deviceCode} (${device.name}).`,
    metadata: { deviceCode: device.deviceCode, fields: Object.keys(data) },
    req,
  });

  return serializeDevice(device);
}

/**
 * Retires a device from active inventory (soft delete). Rental history and
 * audit trails are preserved, and no remote wipe is triggered.
 */
export async function retireDevice(id, req) {
  const existing = await prisma.device.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Device');
  if (existing.archivedAt) throw new ConflictError('This device is already retired.');

  const activeRental = await prisma.rental.findFirst({
    where: { deviceId: id, status: { in: ['RENTED', 'MAINTENANCE'] } },
    select: { referenceNumber: true },
  });
  if (activeRental) {
    throw new ConflictError(
      `Device has an active rental (${activeRental.referenceNumber}). Return or close the rental before retiring it.`,
    );
  }

  const device = await prisma.device.update({
    where: { id },
    data: {
      archivedAt: new Date(),
      enrollmentTokenName: null,
      enrollmentTokenExpiresAt: null,
      enrollmentQrData: null,
    },
    include: listInclude,
  });

  await writeAudit({
    adminId: req.admin.id,
    action: 'DEVICE_RETIRED',
    entityType: 'device',
    entityId: id,
    description: `Retired device ${device.deviceCode} (${device.name}) from active inventory.`,
    metadata: {
      deviceCode: device.deviceCode,
      provider: device.managementProvider,
      remoteWipeTriggered: false,
    },
    req,
  });

  return serializeDevice(device);
}
