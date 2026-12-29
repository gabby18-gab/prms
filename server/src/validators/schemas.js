import { z } from 'zod';

export const uuid = z.string().uuid('Invalid identifier.');
export const emptyToUndefined = (schema) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema);
export const emptyToNull = (schema) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), schema);

export const packageNameSchema = z
  .string()
  .trim()
  .min(3, 'Package name is too short.')
  .max(200, 'Package name is too long.')
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,
    'Use an Android package name such as com.roblox.client.',
  );

const optionalText = (max) =>
  emptyToNull(z.union([z.string().trim().max(max, `Must be ${max} characters or fewer.`), z.null()])).optional();

// ── Authentication ───────────────────────────────────────────
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190),
  password: z.string().min(1, 'Password is required.').max(200),
});

// ── Devices ──────────────────────────────────────────────────
export const deviceCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{2,23}$/, 'Use 3–24 uppercase letters, numbers, or hyphens (for example PHONE-011).');

export const createDeviceSchema = z.object({
  name: z.string().trim().min(2, 'Device name is required.').max(120),
  model: z.string().trim().min(1, 'Model is required.').max(120),
  androidVersion: z.string().trim().min(1, 'Android version is required.').max(40),
  serialNumber: optionalText(80),
  deviceCode: emptyToUndefined(deviceCodeSchema.optional()),
  notes: optionalText(2000),
});

export const updateDeviceSchema = z
  .object({
    name: z.string().trim().min(2, 'Device name is required.').max(120).optional(),
    model: z.string().trim().min(1, 'Model is required.').max(120).optional(),
    androidVersion: z.string().trim().min(1, 'Android version is required.').max(40).optional(),
    serialNumber: optionalText(80),
    notes: optionalText(2000),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update.' });

// WORK_PROFILE (default) enrolls an already-set-up phone from the Android Device Policy
// app without a factory reset. FULLY_MANAGED requires a factory reset and the first-boot wizard.
export const androidEnrollmentSchema = z.object({
  mode: z
    .enum(['WORK_PROFILE', 'FULLY_MANAGED'], {
      errorMap: () => ({ message: 'Enrollment mode must be WORK_PROFILE or FULLY_MANAGED.' }),
    })
    .optional(),
});

// ── Applications & policies ──────────────────────────────────
const managedConfigurationSchema = emptyToNull(z.record(z.any()).nullable())
  .optional()
  .refine((value) => value == null || JSON.stringify(value).length <= 4000, {
    message: 'Managed configuration must be 4000 characters or fewer.',
  });

export const policyApplicationSchema = z.object({
  packageName: packageNameSchema,
  appName: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
  category: optionalText(80),
  access: z.enum(['ALLOWED', 'BLOCKED'], { errorMap: () => ({ message: 'Access must be ALLOWED or BLOCKED.' }) }),
  managedConfiguration: managedConfigurationSchema,
});

const policyApplicationsSchema = z
  .array(policyApplicationSchema)
  .max(100, 'A policy can contain at most 100 applications.')
  .refine(
    (entries) => new Set(entries.map((entry) => entry.packageName.toLowerCase())).size === entries.length,
    { message: 'Each package may only appear once in a policy.' },
  );

export const createPolicySchema = z.object({
  name: z.string().trim().min(2, 'Policy name is required.').max(120),
  description: optionalText(1000),
  strictAllowlist: z.boolean().default(true),
  applications: policyApplicationsSchema.default([]),
});

export const updatePolicySchema = z.object({
  name: z.string().trim().min(2, 'Policy name is required.').max(120),
  description: optionalText(1000),
  strictAllowlist: z.boolean(),
  applications: policyApplicationsSchema,
});

export const assignPolicySchema = z.object({
  deviceIds: z.array(uuid).max(500).default([]),
  groupIds: z.array(uuid).max(200).default([]),
  syncNow: z.boolean().default(false),
});

export const devicePolicySchema = z.object({
  policyId: emptyToNull(uuid.nullable()).optional(),
  syncNow: z.boolean().default(true),
});

export const createApplicationSchema = z.object({
  packageName: packageNameSchema,
  appName: z.string().trim().min(1, 'Application name is required.').max(120),
  category: optionalText(80),
  description: optionalText(500),
});

// ── Device groups ────────────────────────────────────────────
export const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Group name is required.').max(120),
  description: optionalText(1000),
  policyId: emptyToNull(uuid.nullable()).optional(),
  deviceIds: z.array(uuid).max(500).default([]),
  syncNow: z.boolean().default(false),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2, 'Group name is required.').max(120).optional(),
  description: optionalText(1000),
  policyId: emptyToNull(uuid.nullable()).optional(),
  deviceIds: z.array(uuid).max(500).optional(),
  syncNow: z.boolean().default(false),
});

// ── Rentals ──────────────────────────────────────────────────
const dateSchema = (label) => z.coerce.date({ errorMap: () => ({ message: `Enter a valid ${label}.` }) });

export const createRentalSchema = z.object({
  deviceId: uuid,
  customerName: z.string().trim().min(2, 'Customer name is required.').max(120),
  customerContact: optionalText(120),
  startDate: dateSchema('start date'),
  expectedReturnDate: dateSchema('expected return date'),
  status: z.enum(['RENTED', 'MAINTENANCE']).default('RENTED'),
  notes: optionalText(2000),
});

export const updateRentalSchema = z.object({
  customerName: z.string().trim().min(2, 'Customer name is required.').max(120).optional(),
  customerContact: optionalText(120),
  startDate: dateSchema('start date').optional(),
  expectedReturnDate: dateSchema('expected return date').optional(),
  actualReturnDate: emptyToNull(dateSchema('actual return date').nullable()).optional(),
  status: z.enum(['AVAILABLE', 'RENTED', 'RETURNED', 'MAINTENANCE']).optional(),
  notes: optionalText(2000),
});

// ── Settings ─────────────────────────────────────────────────
export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(200),
    newPassword: z
      .string()
      .min(10, 'Use at least 10 characters.')
      .max(128, 'Use 128 characters or fewer.')
      .regex(/[a-z]/, 'Include a lowercase letter.')
      .regex(/[A-Z]/, 'Include an uppercase letter.')
      .regex(/[0-9]/, 'Include a number.'),
    confirmPassword: z.string().min(1, 'Confirm the new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const updateShopSchema = z.object({
  name: z.string().trim().min(2, 'Shop name is required.').max(120),
  address: optionalText(300),
  phone: optionalText(50),
  email: emptyToUndefined(z.string().trim().email('Enter a valid email address.').max(190).optional()),
});

export const updateRestrictionDefaultsSchema = z.object({
  defaultStrictAllowlist: z.boolean(),
  defaultBlockedPackages: z
    .array(packageNameSchema)
    .max(50, 'At most 50 default blocked packages.')
    .refine((list) => new Set(list.map((p) => p.toLowerCase())).size === list.length, {
      message: 'Each package may only appear once.',
    }),
});

export const activateProviderSchema = z.object({
  provider: z.enum(['DEMO', 'ANDROID_MANAGEMENT'], {
    errorMap: () => ({ message: 'Provider must be DEMO or ANDROID_MANAGEMENT.' }),
  }),
});

export const androidConfigSchema = z.object({
  serviceAccountJson: emptyToUndefined(z.string().max(20000, 'Service-account JSON is too large.').optional()),
  projectId: optionalText(63),
  enterpriseName: optionalText(120),
  callbackUrl: optionalText(500),
});

export const androidSignupSchema = z.object({
  callbackUrl: optionalText(500),
});

export const androidCompleteSignupSchema = z.object({
  enterpriseToken: z.string().trim().min(10, 'Enterprise token is missing.').max(4000),
  enterpriseDisplayName: optionalText(100),
});

// ── Query filters ────────────────────────────────────────────
const optionalUuidQuery = emptyToUndefined(uuid.optional());
const optionalEnumQuery = (values) => emptyToUndefined(z.enum(values).optional());

export const deviceListQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
  provider: optionalEnumQuery(['UNMANAGED', 'DEMO', 'ANDROID_MANAGEMENT']),
  enrollmentStatus: optionalEnumQuery(['NOT_ENROLLED', 'PENDING', 'ENROLLED', 'FAILED']),
  connectionStatus: optionalEnumQuery(['ONLINE', 'OFFLINE', 'UNKNOWN']),
  availability: optionalEnumQuery(['AVAILABLE', 'RENTED', 'MAINTENANCE']),
  search: z.string().trim().max(100).optional(),
});

export const rentalListQuerySchema = z.object({
  status: optionalEnumQuery(['AVAILABLE', 'RENTED', 'RETURNED', 'MAINTENANCE']),
  deviceId: optionalUuidQuery,
  search: z.string().trim().max(100).optional(),
});

export const auditListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: emptyToUndefined(z.string().trim().max(80).optional()),
  entityType: emptyToUndefined(z.string().trim().max(60).optional()),
  search: emptyToUndefined(z.string().trim().max(100).optional()),
});
