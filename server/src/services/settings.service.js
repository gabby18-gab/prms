import bcrypt from 'bcrypt';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { writeAudit } from '../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { serializeAdmin } from '../lib/serializers.js';
import { getProviderSummary } from './providerConfig.service.js';

const SHOP_KEY = 'shop_info';
const RESTRICTION_KEY = 'restriction_defaults';

const DEFAULT_SHOP = {
  name: 'Phone Rental Shop',
  address: '',
  phone: '',
  email: '',
};

const DEFAULT_RESTRICTIONS = {
  defaultStrictAllowlist: true,
  defaultBlockedPackages: ['com.roblox.client'],
};

export async function getShopInfo() {
  const row = await prisma.setting.findUnique({ where: { key: SHOP_KEY } });
  return { ...DEFAULT_SHOP, ...(row?.value || {}) };
}

export async function updateShopInfo(input, req) {
  const value = {
    name: input.name.trim(),
    address: input.address?.trim() || '',
    phone: input.phone?.trim() || '',
    email: input.email?.trim() || '',
  };
  await prisma.setting.upsert({
    where: { key: SHOP_KEY },
    update: { value },
    create: { key: SHOP_KEY, value },
  });
  await writeAudit({
    adminId: req.admin.id,
    action: 'SHOP_INFO_UPDATED',
    entityType: 'settings',
    entityId: SHOP_KEY,
    description: `Updated shop information for "${value.name}".`,
    metadata: { fields: Object.keys(input) },
    req,
  });
  return value;
}

export async function getRestrictionDefaults() {
  const row = await prisma.setting.findUnique({ where: { key: RESTRICTION_KEY } });
  return { ...DEFAULT_RESTRICTIONS, ...(row?.value || {}) };
}

export async function updateRestrictionDefaults(input, req) {
  const value = {
    defaultStrictAllowlist: Boolean(input.defaultStrictAllowlist),
    defaultBlockedPackages: [...new Set(input.defaultBlockedPackages || [])],
  };
  await prisma.setting.upsert({
    where: { key: RESTRICTION_KEY },
    update: { value },
    create: { key: RESTRICTION_KEY, value },
  });
  await writeAudit({
    adminId: req.admin.id,
    action: 'RESTRICTION_DEFAULTS_UPDATED',
    entityType: 'settings',
    entityId: RESTRICTION_KEY,
    description: 'Updated default app-restriction settings for new policies.',
    metadata: value,
    req,
  });
  return value;
}

export async function updateProfile(adminId, input, req) {
  const admin = await prisma.admin.findUnique({ where: { id: adminId } });
  if (!admin) throw new NotFoundError('Administrator');

  const email = input.email.trim().toLowerCase();
  if (email !== admin.email) {
    const duplicate = await prisma.admin.findFirst({ where: { email, id: { not: adminId } }, select: { id: true } });
    if (duplicate) throw new ConflictError('An administrator with this email already exists.');
  }

  const updated = await prisma.admin.update({
    where: { id: adminId },
    data: { name: input.name.trim(), email },
  });

  await writeAudit({
    adminId,
    action: 'PROFILE_UPDATED',
    entityType: 'admin',
    entityId: adminId,
    description: `Updated administrator profile (${updated.name}).`,
    metadata: { fields: Object.keys(input) },
    req,
  });

  return serializeAdmin(updated);
}

export async function changePassword(adminId, { currentPassword, newPassword }, req) {
  const admin = await prisma.admin.findUnique({ where: { id: adminId } });
  if (!admin) throw new NotFoundError('Administrator');

  const matches = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!matches) {
    throw new ValidationError('Current password is incorrect.', { currentPassword: 'Incorrect password.' });
  }
  const same = await bcrypt.compare(newPassword, admin.passwordHash);
  if (same) {
    throw new ValidationError('New password must be different from the current password.', {
      newPassword: 'Choose a password you have not used here before.',
    });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction(async (tx) => {
    await tx.admin.update({ where: { id: adminId }, data: { passwordHash } });
    await tx.session.updateMany({
      where: { adminId, id: { not: req.session.id }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });

  await writeAudit({
    adminId,
    action: 'PASSWORD_CHANGED',
    entityType: 'admin',
    entityId: adminId,
    description: 'Administrator changed their password. Other sessions were signed out.',
    metadata: { otherSessionsRevoked: true },
    req,
  });

  return { changed: true, message: 'Password changed. All other sessions have been signed out.' };
}

export async function getSecurityInfo(adminId) {
  const now = new Date();
  const activeSessions = await prisma.session.count({
    where: { adminId, revokedAt: null, expiresAt: { gt: now } },
  });
  return {
    sessionTtlHours: env.sessionTtlHours,
    cookieName: env.sessionCookieName,
    cookieHttpOnly: true,
    cookieSecure: env.cookieSecure || env.isProduction,
    cookieSameSite: 'Strict',
    passwordHashing: 'bcrypt (cost 12)',
    activeSessions,
    rateLimits: {
      login: '10 attempts per 15 minutes per IP',
      api: '300 requests per 15 minutes per IP',
    },
    sessionPolicy: `Sessions expire after ${env.sessionTtlHours} hour(s). Changing your password revokes all other sessions.`,
    transportNote: env.isProduction
      ? 'Production mode: set COOKIE_SECURE=true and serve PRMS over HTTPS.'
      : 'Development mode: cookies are not marked Secure unless COOKIE_SECURE=true.',
  };
}

export async function revokeOtherSessions(adminId, currentSessionId, req) {
  const result = await prisma.session.updateMany({
    where: { adminId, id: { not: currentSessionId }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await writeAudit({
    adminId,
    action: 'SESSIONS_REVOKED',
    entityType: 'admin',
    entityId: adminId,
    description: `Signed out ${result.count} other administrator session(s).`,
    metadata: { revokedCount: result.count },
    req,
  });
  return { revokedCount: result.count };
}

export async function getSettingsBundle(admin, sessionId, req = null) {
  const [profile, shop, restrictionDefaults, provider, security] = await Promise.all([
    prisma.admin.findUnique({ where: { id: admin.id } }),
    getShopInfo(),
    getRestrictionDefaults(),
    getProviderSummary(req),
    getSecurityInfo(admin.id),
  ]);
  return {
    profile: serializeAdmin(profile),
    shop,
    restrictionDefaults,
    provider,
    security: { ...security, currentSessionId: sessionId },
  };
}
