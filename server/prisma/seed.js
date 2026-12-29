import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import { env } from '../src/config/env.js';

const prisma = new PrismaClient();

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000);
const daysFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

const DEMO_SYNC_MESSAGE =
  'DEMO ONLY: simulated locally in PRMS. No command was sent to a real phone, so this does not mean the restrictions are active on a device.';

const APP_SEED = [
  ['com.roblox.client', 'Roblox', 'Games', 'User-generated games platform. Prohibited on rental phones.'],
  ['com.mojang.minecraftpe', 'Minecraft', 'Games', 'Sandbox game. Prohibited on rental phones.'],
  ['com.google.android.youtube', 'YouTube', 'Entertainment', 'Video streaming.'],
  ['com.spotify.music', 'Spotify', 'Entertainment', 'Music streaming.'],
  ['com.android.chrome', 'Chrome', 'Browser', 'Shop-approved web browser.'],
  ['com.google.android.apps.maps', 'Google Maps', 'Navigation', 'Navigation and directions.'],
  ['com.google.android.calculator', 'Calculator', 'Utilities', 'Built-in calculator.'],
  ['com.google.android.apps.photos', 'Google Photos', 'Utilities', 'Photo gallery.'],
  ['com.google.android.gm', 'Gmail', 'Communication', 'Email.'],
  ['com.facebook.orca', 'Messenger', 'Communication', 'Messaging app.'],
  ['com.whatsapp', 'WhatsApp', 'Communication', 'Messaging and calls.'],
];

async function seedAdmin() {
  const email = env.adminEmail.toLowerCase();
  const existing = await prisma.admin.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin already exists: ${email}`);
    return existing;
  }
  if (!env.adminPassword) {
    throw new Error('ADMIN_PASSWORD is required to seed the first administrator.');
  }
  const passwordHash = await bcrypt.hash(env.adminPassword, 12);
  const admin = await prisma.admin.create({
    data: { name: env.adminName, email, passwordHash, role: 'ADMIN' },
  });
  console.log(`Created initial administrator: ${email}`);
  return admin;
}

async function seedSettings() {
  const defaults = [
    ['device_provider', { provider: env.defaultDeviceProvider }],
    ['shop_info', { name: 'Phone Rental Shop', address: '', phone: '', email: '' }],
    ['restriction_defaults', { defaultStrictAllowlist: true, defaultBlockedPackages: ['com.roblox.client'] }],
  ];
  for (const [key, value] of defaults) {
    const existing = await prisma.setting.findUnique({ where: { key } });
    if (!existing) await prisma.setting.create({ data: { key, value } });
  }
}

/**
 * Starter app catalog and three policy templates. These are real, editable
 * records (not demo data): they give a new shop useful policies to assign to
 * real Android Enterprise devices. No devices, groups, or rentals are created.
 */
async function seedStarterCatalog(admin) {
  const policiesCount = await prisma.appPolicy.count();
  if (policiesCount > 0) {
    console.log('Application policies already exist — skipping starter catalog.');
    return null;
  }

  const apps = {};
  for (const [packageName, appName, category, description] of APP_SEED) {
    apps[packageName] = await prisma.application.upsert({
      where: { packageName },
      update: {},
      create: { packageName, appName, category, description },
    });
  }

  const policyApps = (entries) =>
    entries.map(([packageName, access]) => ({
      applicationId: apps[packageName].id,
      access,
    }));

  const noGames = await prisma.appPolicy.create({
    data: {
      name: 'NO GAMES',
      description:
        'Shop default for rental phones. Blocks games and entertainment apps such as Roblox while keeping approved essentials available.',
      strictAllowlist: true,
      version: 2,
      createdById: admin.id,
      applications: {
        create: policyApps([
          ['com.roblox.client', 'BLOCKED'],
          ['com.mojang.minecraftpe', 'BLOCKED'],
          ['com.google.android.youtube', 'BLOCKED'],
          ['com.spotify.music', 'BLOCKED'],
          ['com.android.chrome', 'ALLOWED'],
          ['com.google.android.apps.maps', 'ALLOWED'],
          ['com.google.android.calculator', 'ALLOWED'],
          ['com.google.android.apps.photos', 'ALLOWED'],
          ['com.facebook.orca', 'ALLOWED'],
          ['com.whatsapp', 'ALLOWED'],
        ]),
      },
    },
  });

  const rentalBasic = await prisma.appPolicy.create({
    data: {
      name: 'RENTAL BASIC',
      description: 'Essential apps for short-term rentals. Blocks games, video, music, and social messaging except Gmail.',
      strictAllowlist: true,
      version: 1,
      createdById: admin.id,
      applications: {
        create: policyApps([
          ['com.roblox.client', 'BLOCKED'],
          ['com.mojang.minecraftpe', 'BLOCKED'],
          ['com.google.android.youtube', 'BLOCKED'],
          ['com.spotify.music', 'BLOCKED'],
          ['com.facebook.orca', 'BLOCKED'],
          ['com.whatsapp', 'BLOCKED'],
          ['com.android.chrome', 'ALLOWED'],
          ['com.google.android.apps.maps', 'ALLOWED'],
          ['com.google.android.calculator', 'ALLOWED'],
          ['com.google.android.apps.photos', 'ALLOWED'],
          ['com.google.android.gm', 'ALLOWED'],
        ]),
      },
    },
  });

  const openRental = await prisma.appPolicy.create({
    data: {
      name: 'OPEN RENTAL (BLOCK GAMES)',
      description: 'Non-strict policy that blocks only explicitly prohibited games. Other Play Store apps stay available.',
      strictAllowlist: false,
      version: 1,
      createdById: admin.id,
      applications: {
        create: policyApps([
          ['com.roblox.client', 'BLOCKED'],
          ['com.mojang.minecraftpe', 'BLOCKED'],
        ]),
      },
    },
  });

  console.log('Seeded 11 catalog apps and 3 starter policies (NO GAMES, RENTAL BASIC, OPEN RENTAL). No devices created.');
  return { noGames, rentalBasic, openRental };
}

/**
 * Optional training/demo inventory. Only runs when BOTH ENABLE_DEMO_MODE=true
 * and SEED_DEMO_DATA=true. Every record is explicitly labelled DEMO/UNMANAGED
 * and never touches a real phone.
 */
async function seedDemoInventory(admin) {
  if (!env.enableDemoMode || !env.seedDemoData) return;
  const devicesCount = await prisma.device.count();
  if (devicesCount > 0) {
    console.log('Devices already exist — skipping demo inventory seed.');
    return;
  }
  const catalog = await seedStarterCatalog(admin);
  if (!catalog) {
    console.log('Starter policies already exist — skipping demo inventory seed.');
    return;
  }
  const { noGames, rentalBasic, openRental } = catalog;

  const deviceSeed = [
    ['PHONE-001', 'Counter A1', 'Samsung Galaxy A15', '14', 'R5CX10A1', 'DEMO', 'ENROLLED', 'ONLINE', 'AVAILABLE', 'Printed QR label attached inside battery cover.'],
    ['PHONE-002', 'Counter A2', 'Xiaomi Redmi Note 13', '14', 'R5CX10A2', 'DEMO', 'ENROLLED', 'ONLINE', 'RENTED', 'Includes 33W charger.'],
    ['PHONE-003', 'Counter A3', 'Realme C67', '14', 'R5CX10A3', 'DEMO', 'ENROLLED', 'OFFLINE', 'AVAILABLE', 'Last seen on shop Wi-Fi.'],
    ['PHONE-004', 'Counter B1', 'Samsung Galaxy A05s', '14', 'R5CX10B1', 'DEMO', 'ENROLLED', 'ONLINE', 'RENTED', 'Includes clear case.'],
    ['PHONE-005', 'Counter B2', 'Xiaomi Redmi 13C', '13', 'R5CX10B2', 'DEMO', 'ENROLLED', 'OFFLINE', 'RENTED', 'Battery saver enabled by default.'],
    ['PHONE-006', 'Counter B3', 'OPPO A18', '13', 'R5CX10B3', 'DEMO', 'ENROLLED', 'ONLINE', 'AVAILABLE', ''],
    ['PHONE-007', 'Shelf C1', 'vivo Y17s', '13', 'R5CX10C1', 'DEMO', 'ENROLLED', 'ONLINE', 'AVAILABLE', ''],
    ['PHONE-008', 'Shelf C2', 'Samsung Galaxy A15', '14', 'R5CX10C2', 'DEMO', 'ENROLLED', 'ONLINE', 'RENTED', 'Policy update pending demo sync.'],
    ['PHONE-009', 'Shelf C3', 'Infinix Hot 40i', '13', 'R5CX10C3', 'DEMO', 'ENROLLED', 'OFFLINE', 'MAINTENANCE', 'Charging port replacement.'],
    ['PHONE-010', 'Testing T1', 'Tecno Spark 20', '13', 'R5CX10T1', 'DEMO', 'NOT_ENROLLED', 'UNKNOWN', 'AVAILABLE', 'Spare unit — enroll before renting.'],
    ['PHONE-011', 'Testing T2', 'Realme Note 50', '13', 'R5CX10T2', 'DEMO', 'NOT_ENROLLED', 'UNKNOWN', 'AVAILABLE', 'Spare unit — enroll before renting.'],
    ['PHONE-012', 'Legacy L1', 'Nokia G21', '12', 'R5CX10L1', 'UNMANAGED', 'NOT_ENROLLED', 'UNKNOWN', 'AVAILABLE', 'Legacy inventory record registered before Android Enterprise was adopted.'],
  ];

  const devices = {};
  for (const [deviceCode, name, model, androidVersion, serialNumber, provider, enrollmentStatus, connectionStatus, availability, notes] of deviceSeed) {
    devices[deviceCode] = await prisma.device.create({
      data: {
        deviceCode,
        name,
        model,
        androidVersion,
        serialNumber,
        notes: notes || null,
        managementProvider: provider,
        enrollmentStatus,
        connectionStatus,
        availability,
        providerDeviceName:
          provider === 'DEMO' && enrollmentStatus === 'ENROLLED' ? `demo://devices/${deviceCode.toLowerCase()}` : null,
        lastStatusReportAt: enrollmentStatus === 'ENROLLED' ? minutesAgo(connectionStatus === 'ONLINE' ? 3 : 190) : null,
        lastSyncAt: enrollmentStatus === 'ENROLLED' ? minutesAgo(connectionStatus === 'ONLINE' ? 8 : 240) : null,
      },
    });
  }

  const groupDefs = [
    ['All Rental Devices', 'Every enrolled rental handset managed by the shop.', null, ['PHONE-001', 'PHONE-002', 'PHONE-003', 'PHONE-004', 'PHONE-005', 'PHONE-006', 'PHONE-007', 'PHONE-008', 'PHONE-009']],
    ['Rental Group A', 'Daily rental units assigned to counter A.', noGames.id, ['PHONE-001', 'PHONE-002', 'PHONE-003', 'PHONE-004']],
    ['Rental Group B', 'Daily rental units assigned to counter B.', rentalBasic.id, ['PHONE-005', 'PHONE-006', 'PHONE-007']],
    ['Testing Devices', 'Spare and test units that are not yet ready for rental.', openRental.id, ['PHONE-010', 'PHONE-011']],
  ];
  for (const [name, description, policyId, codes] of groupDefs) {
    await prisma.deviceGroup.create({
      data: {
        name,
        description,
        policyId,
        members: { create: codes.map((code) => ({ deviceId: devices[code].id })) },
      },
    });
  }

  const assign = async (code, policy, { status, applied, policyName, message, lastAttemptAt, lastSyncedAt }) => {
    await prisma.devicePolicy.create({
      data: {
        deviceId: devices[code].id,
        policyId: policy.id,
        desiredVersion: policy.version,
        appliedVersion: applied ?? null,
        providerPolicyName: policyName || null,
        providerPolicyVersion: status === 'DEMO_SIMULATED' ? String(policy.version) : null,
        syncStatus: status,
        syncMessage: message,
        lastAttemptAt: lastAttemptAt || null,
        lastSyncedAt: lastSyncedAt || null,
      },
    });
  };

  const sim = (policy) => ({
    status: 'DEMO_SIMULATED',
    applied: policy.version,
    policyName: `demo://policies/${policy.id}`,
    message: DEMO_SYNC_MESSAGE,
    lastAttemptAt: minutesAgo(12),
    lastSyncedAt: minutesAgo(12),
  });
  const pendingDemo = {
    status: 'PENDING',
    applied: null,
    message: 'Policy updated in PRMS. Synchronization has not been simulated yet. Click Sync now on this device.',
    lastAttemptAt: null,
    lastSyncedAt: null,
  };

  await assign('PHONE-001', noGames, sim(noGames));
  await assign('PHONE-002', noGames, sim(noGames));
  await assign('PHONE-003', noGames, pendingDemo);
  await assign('PHONE-004', noGames, sim(noGames));
  await assign('PHONE-005', rentalBasic, sim(rentalBasic));
  await assign('PHONE-006', rentalBasic, sim(rentalBasic));
  await assign('PHONE-007', rentalBasic, sim(rentalBasic));
  await assign('PHONE-008', noGames, { ...pendingDemo, message: 'NO GAMES was updated to version 2. Synchronization has not been simulated yet.' });
  await assign('PHONE-009', noGames, sim(noGames));
  await assign('PHONE-012', noGames, {
    status: 'NOT_CONFIGURED',
    applied: null,
    message: 'This legacy device is unmanaged and cannot receive app restrictions.',
  });

  await prisma.rental.createMany({
    data: [
      {
        referenceNumber: 'RNT-20261201-0001',
        deviceId: devices['PHONE-001'].id,
        customerName: 'Sofia Mendoza',
        customerContact: '0917 555 0101',
        startDate: daysFromNow(-20),
        expectedReturnDate: daysFromNow(-13),
        actualReturnDate: daysFromNow(-14),
        status: 'RETURNED',
        notes: 'Returned complete with charger and case.',
        createdById: admin.id,
      },
      {
        referenceNumber: 'RNT-20261220-0001',
        deviceId: devices['PHONE-002'].id,
        customerName: 'Maya Reyes',
        customerContact: '0917 555 0102',
        startDate: daysFromNow(-5),
        expectedReturnDate: daysFromNow(2),
        status: 'RENTED',
        notes: 'Week-long rental. ID verified at pickup.',
        createdById: admin.id,
      },
      {
        referenceNumber: 'RNT-20261218-0001',
        deviceId: devices['PHONE-004'].id,
        customerName: 'James Cruz',
        customerContact: '0917 555 0103',
        startDate: daysFromNow(-9),
        expectedReturnDate: daysFromNow(-1),
        status: 'RENTED',
        notes: 'Overdue — follow up with customer.',
        createdById: admin.id,
      },
      {
        referenceNumber: 'RNT-20261222-0001',
        deviceId: devices['PHONE-005'].id,
        customerName: 'Alyssa Garcia',
        customerContact: '0917 555 0104',
        startDate: daysFromNow(-3),
        expectedReturnDate: daysFromNow(3),
        status: 'RENTED',
        notes: '',
        createdById: admin.id,
      },
      {
        referenceNumber: 'RNT-20261215-0001',
        deviceId: devices['PHONE-008'].id,
        customerName: 'Daniel Flores',
        customerContact: '0917 555 0105',
        startDate: daysFromNow(-8),
        expectedReturnDate: daysFromNow(1),
        status: 'RENTED',
        notes: '',
        createdById: admin.id,
      },
      {
        referenceNumber: 'RNT-20261210-0001',
        deviceId: devices['PHONE-009'].id,
        customerName: 'In-house Service',
        customerContact: '',
        startDate: daysFromNow(-2),
        expectedReturnDate: daysFromNow(2),
        status: 'MAINTENANCE',
        notes: 'Charging port replacement; device is with the repair technician.',
        createdById: admin.id,
      },
    ],
  });

  const auditRows = [
    ['PROVIDER_ACTIVATED', 'provider', 'DEMO', 'Activated DEMO provider mode. Demo inventory is simulation-only.', 1],
    ['DEVICE_REGISTERED', 'device', devices['PHONE-012'].id, 'Registered device PHONE-012 (Legacy L1) as an unmanaged inventory record.', 1],
    ['DEVICE_REGISTERED', 'device', devices['PHONE-011'].id, 'Registered device PHONE-011 (Testing T2, Realme Note 50).', 3],
    ['DEVICE_REGISTERED', 'device', devices['PHONE-010'].id, 'Registered device PHONE-010 (Testing T1, Tecno Spark 20).', 4],
    ['POLICY_CREATED', 'policy', openRental.id, 'Created application policy "OPEN RENTAL (BLOCK GAMES)".', 6],
    ['POLICY_CREATED', 'policy', rentalBasic.id, 'Created application policy "RENTAL BASIC".', 7],
    ['POLICY_CREATED', 'policy', noGames.id, 'Created application policy "NO GAMES" (4 blocked, 6 allowed).', 8],
    ['POLICY_UPDATED', 'policy', noGames.id, 'Updated application policy "NO GAMES" to version 2.', 2],
    ['POLICY_ASSIGNED', 'policy', noGames.id, 'Assigned policy "NO GAMES" (v2) to 4 device(s) and 1 group(s).', 2],
    ['POLICY_SYNC', 'device', devices['PHONE-001'].id, 'Policy synchronization for PHONE-001: DEMO_SIMULATED (demo simulation).', 1],
    ['RENTAL_CREATED', 'rental', null, 'Created rental RNT-20261222-0001 for PHONE-005 (Alyssa Garcia).', 1],
  ];
  for (const [action, entityType, entityId, description, minutes] of auditRows) {
    await prisma.auditLog.create({
      data: {
        adminId: admin.id,
        action,
        entityType,
        entityId: entityId || null,
        description,
        metadata: { seeded: true },
        createdAt: minutesAgo(minutes),
      },
    });
  }

  console.log('Seeded 12 demo devices (clearly labelled DEMO/UNMANAGED), 4 groups, 6 rentals, and sample audit logs.');
}

async function main() {
  const admin = await seedAdmin();
  await seedSettings();
  await seedStarterCatalog(admin);
  if (env.seedDemoData) {
    await seedDemoInventory(admin);
  } else {
    console.log('Demo inventory not seeded (ENABLE_DEMO_MODE/SEED_DEMO_DATA not both true).');
  }
  console.log(
    `Default provider for new devices: ${env.defaultDeviceProvider === 'DEMO' ? 'DEMO (simulation only)' : 'Android Enterprise (real phones)'}.`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
