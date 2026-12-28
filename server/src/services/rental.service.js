import { prisma } from '../lib/prisma.js';
import { writeAudit } from '../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';

const ACTIVE_STATUSES = ['RENTED', 'MAINTENANCE'];
const RELEASE_STATUSES = ['RETURNED', 'AVAILABLE'];

const rentalInclude = {
  device: {
    select: {
      id: true,
      deviceCode: true,
      name: true,
      model: true,
      androidVersion: true,
      availability: true,
      archivedAt: true,
    },
  },
  createdBy: { select: { id: true, name: true } },
};

function toDate(value, field) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`Invalid ${field}.`, { [field]: 'Enter a valid date.' });
  }
  return date;
}

function validateDateRange(startDate, expectedReturnDate) {
  if (expectedReturnDate.getTime() < startDate.getTime()) {
    throw new ValidationError('Expected return date cannot be before the rental start date.', {
      expectedReturnDate: 'Must be on or after the start date.',
    });
  }
}

function availabilityForRentalStatus(status) {
  return status === 'MAINTENANCE' ? 'MAINTENANCE' : 'RENTED';
}

async function fetchRental(id) {
  const rental = await prisma.rental.findUnique({ where: { id }, include: rentalInclude });
  if (!rental) throw new NotFoundError('Rental');
  return rental;
}

export async function nextRentalReference() {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `RNT-${datePart}-`;
  const rows = await prisma.rental.findMany({
    where: { referenceNumber: { startsWith: prefix } },
    select: { referenceNumber: true },
  });
  let max = 0;
  for (const row of rows) {
    const match = /-(\d+)$/.exec(row.referenceNumber);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

export async function listRentals(filters = {}) {
  const where = {};
  if (filters.status) where.status = filters.status;
  if (filters.deviceId) where.deviceId = filters.deviceId;
  if (filters.search) {
    const search = filters.search.trim();
    where.OR = [
      { referenceNumber: { contains: search, mode: 'insensitive' } },
      { customerName: { contains: search, mode: 'insensitive' } },
      { customerContact: { contains: search, mode: 'insensitive' } },
      { device: { deviceCode: { contains: search, mode: 'insensitive' } } },
      { device: { name: { contains: search, mode: 'insensitive' } } },
    ];
  }
  const rentals = await prisma.rental.findMany({
    where,
    include: rentalInclude,
    orderBy: [{ createdAt: 'desc' }],
  });
  return { items: rentals, total: rentals.length };
}

export async function getRentalById(id) {
  return fetchRental(id);
}

export async function createRental(input, req) {
  const device = await prisma.device.findUnique({ where: { id: input.deviceId } });
  if (!device) throw new NotFoundError('Device');
  if (device.archivedAt) throw new ConflictError('Retired devices cannot be rented.');
  if (device.availability !== 'AVAILABLE') {
    throw new ConflictError(
      `Device ${device.deviceCode} is currently ${device.availability.toLowerCase()} and cannot be rented.`,
    );
  }

  const activeRental = await prisma.rental.findFirst({
    where: { deviceId: device.id, status: { in: ACTIVE_STATUSES } },
    select: { referenceNumber: true },
  });
  if (activeRental) {
    throw new ConflictError(`Device ${device.deviceCode} already has an active rental (${activeRental.referenceNumber}).`);
  }

  const status = input.status || 'RENTED';
  if (!ACTIVE_STATUSES.includes(status)) {
    throw new ValidationError('A new rental must start as RENTED or MAINTENANCE.', {
      status: 'Choose RENTED or MAINTENANCE.',
    });
  }

  const startDate = toDate(input.startDate, 'startDate');
  const expectedReturnDate = toDate(input.expectedReturnDate, 'expectedReturnDate');
  validateDateRange(startDate, expectedReturnDate);

  let rental = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const referenceNumber = await nextRentalReference();
    try {
      rental = await prisma.$transaction(async (tx) => {
        const created = await tx.rental.create({
          data: {
            referenceNumber,
            deviceId: device.id,
            customerName: input.customerName.trim(),
            customerContact: input.customerContact?.trim() || null,
            startDate,
            expectedReturnDate,
            actualReturnDate: null,
            status,
            notes: input.notes?.trim() || null,
            createdById: req.admin.id,
          },
          include: rentalInclude,
        });
        await tx.device.update({
          where: { id: device.id },
          data: { availability: availabilityForRentalStatus(status) },
        });
        return created;
      });
      break;
    } catch (error) {
      if (error.code === 'P2002') continue; // reference race — allocate the next number
      throw error;
    }
  }
  if (!rental) throw new ConflictError('Could not allocate a unique rental reference. Try again.');

  await writeAudit({
    adminId: req.admin.id,
    action: 'RENTAL_CREATED',
    entityType: 'rental',
    entityId: rental.id,
    description: `Created rental ${rental.referenceNumber} for ${device.deviceCode} (${input.customerName.trim()}).`,
    metadata: {
      referenceNumber: rental.referenceNumber,
      deviceId: device.id,
      deviceCode: device.deviceCode,
      customerName: rental.customerName,
      status: rental.status,
    },
    req,
  });

  return fetchRental(rental.id);
}

export async function updateRental(id, input, req) {
  const existing = await prisma.rental.findUnique({ where: { id }, include: { device: true } });
  if (!existing) throw new NotFoundError('Rental');

  const targetStatus = input.status || existing.status;
  const startDate = input.startDate !== undefined ? toDate(input.startDate, 'startDate') : existing.startDate;
  const expectedReturnDate =
    input.expectedReturnDate !== undefined ? toDate(input.expectedReturnDate, 'expectedReturnDate') : existing.expectedReturnDate;
  validateDateRange(startDate, expectedReturnDate);

  let actualReturnDate = existing.actualReturnDate;
  const becomesActive = ACTIVE_STATUSES.includes(targetStatus);
  const becomesReleased = RELEASE_STATUSES.includes(targetStatus);

  if (becomesActive) {
    actualReturnDate = null;
  } else if (becomesReleased) {
    actualReturnDate =
      input.actualReturnDate !== undefined
        ? toDate(input.actualReturnDate, 'actualReturnDate')
        : existing.actualReturnDate || new Date();
    if (!actualReturnDate) actualReturnDate = new Date();
    if (actualReturnDate.getTime() < startDate.getTime()) {
      throw new ValidationError('Actual return date cannot be before the rental start date.', {
        actualReturnDate: 'Must be on or after the start date.',
      });
    }
  }

  const fromActive = ACTIVE_STATUSES.includes(existing.status);
  const toActive = becomesActive;

  // Validate device availability for any transition that occupies the device.
  if (toActive && (!fromActive || targetStatus !== existing.status)) {
    if (existing.device.archivedAt) throw new ConflictError('This device is retired and cannot be rented.');
    if (!fromActive && existing.device.availability !== 'AVAILABLE') {
      throw new ConflictError(
        `Device ${existing.device.deviceCode} is currently ${existing.device.availability.toLowerCase()} and cannot be rented.`,
      );
    }
    const otherActive = await prisma.rental.findFirst({
      where: { deviceId: existing.deviceId, id: { not: existing.id }, status: { in: ACTIVE_STATUSES } },
      select: { referenceNumber: true },
    });
    if (otherActive) {
      throw new ConflictError(`Device ${existing.device.deviceCode} already has an active rental (${otherActive.referenceNumber}).`);
    }
  }

  const nextData = {
    customerName: input.customerName !== undefined ? input.customerName.trim() : existing.customerName,
    customerContact:
      input.customerContact !== undefined ? input.customerContact?.trim() || null : existing.customerContact,
    startDate,
    expectedReturnDate,
    actualReturnDate,
    status: targetStatus,
    notes: input.notes !== undefined ? input.notes?.trim() || null : existing.notes,
  };

  await prisma.$transaction(async (tx) => {
    await tx.rental.update({ where: { id }, data: nextData });

    if (!existing.device.archivedAt) {
      if (toActive) {
        const availability = availabilityForRentalStatus(targetStatus);
        if (existing.device.availability !== availability) {
          await tx.device.update({ where: { id: existing.deviceId }, data: { availability } });
        }
      } else if (becomesReleased) {
        const otherActive = await tx.rental.findFirst({
          where: { deviceId: existing.deviceId, id: { not: existing.id }, status: { in: ACTIVE_STATUSES } },
          select: { id: true },
        });
        if (!otherActive && existing.device.availability !== 'AVAILABLE') {
          await tx.device.update({ where: { id: existing.deviceId }, data: { availability: 'AVAILABLE' } });
        }
      }
    }
  });

  const statusChanged = targetStatus !== existing.status;
  const released = statusChanged && fromActive && becomesReleased;
  await writeAudit({
    adminId: req.admin.id,
    action: released ? 'RENTAL_RETURNED' : 'RENTAL_UPDATED',
    entityType: 'rental',
    entityId: id,
    description: released
      ? `Returned rental ${existing.referenceNumber} for ${existing.device.deviceCode} (${targetStatus}).`
      : `Updated rental ${existing.referenceNumber}${statusChanged ? ` (${existing.status} → ${targetStatus})` : ''}.`,
    metadata: {
      referenceNumber: existing.referenceNumber,
      deviceId: existing.deviceId,
      deviceCode: existing.device.deviceCode,
      fromStatus: existing.status,
      toStatus: targetStatus,
      fields: Object.keys(input),
    },
    req,
  });

  return fetchRental(id);
}
