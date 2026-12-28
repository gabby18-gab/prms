import bcrypt from 'bcrypt';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { generateSessionToken, hashToken } from '../lib/crypto.js';
import { writeAudit } from '../lib/audit.js';

const DUMMY_HASH = bcrypt.hashSync('prms-dummy-password-for-timing', 12);

export function sessionCookieOptions(expiresAt) {
  return {
    httpOnly: true,
    secure: Boolean(env.cookieSecure || env.isProduction),
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  };
}

export function clearSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: Boolean(env.cookieSecure || env.isProduction),
    sameSite: 'strict',
    path: '/',
  };
}

export async function loginAdmin({ email, password }, req) {
  const admin = await prisma.admin.findUnique({ where: { email: email.toLowerCase() } });
  const passwordOk = await bcrypt.compare(password, admin?.passwordHash || DUMMY_HASH);

  if (!admin || !admin.isActive || !passwordOk) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000);
  const session = await prisma.session.create({
    data: {
      adminId: admin.id,
      tokenHash: hashToken(token),
      expiresAt,
      ipAddress: req.ip || null,
      userAgent: req.get('user-agent')?.slice(0, 500) || null,
    },
  });

  const updatedAdmin = await prisma.admin.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  // Opportunistic cleanup of expired sessions; never touches active sessions.
  prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});

  await writeAudit({
    adminId: admin.id,
    action: 'AUTH_LOGIN',
    entityType: 'admin',
    entityId: admin.id,
    description: `Administrator ${admin.email} signed in.`,
    metadata: { sessionId: session.id },
    req,
  });

  return { admin: updatedAdmin, token, expiresAt };
}

export async function logoutAdmin(req) {
  await prisma.session.updateMany({
    where: { id: req.session.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await writeAudit({
    adminId: req.admin.id,
    action: 'AUTH_LOGOUT',
    entityType: 'admin',
    entityId: req.admin.id,
    description: `Administrator ${req.admin.email} signed out.`,
    req,
  });
}
