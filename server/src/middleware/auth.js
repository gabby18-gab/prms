import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { hashToken } from '../lib/crypto.js';

/**
 * Requires a valid, unrevoked session cookie (or Bearer token for API clients).
 * Attaches req.admin, req.session, and req.authToken.
 */
export async function requireAuth(req, _res, next) {
  try {
    let token = req.cookies?.[env.sessionCookieName] || null;
    const authorization = req.get('authorization');
    if (!token && authorization?.startsWith('Bearer ')) token = authorization.slice(7).trim();
    if (!token) throw new AppError(401, 'AUTH_REQUIRED', 'Please sign in to continue.');

    const session = await prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { admin: true },
    });

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || !session.admin.isActive) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Your session has expired or was signed out. Please sign in again.');
    }

    req.admin = session.admin;
    req.session = session;
    req.authToken = token;
    next();
  } catch (error) {
    next(error);
  }
}
