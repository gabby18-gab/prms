import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { parse } from '../lib/validation.js';
import { loginSchema } from '../validators/schemas.js';
import { serializeAdmin } from '../lib/serializers.js';
import { requireAuth } from '../middleware/auth.js';
import { getProviderSessionSummary } from '../services/providerConfig.service.js';
import {
  clearSessionCookieOptions,
  loginAdmin,
  logoutAdmin,
  sessionCookieOptions,
} from '../services/auth.service.js';

const router = Router();

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: () => env.isTest,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
      },
    });
  },
});

router.post('/login', loginLimiter, async (req, res) => {
  const data = parse(loginSchema, req.body);
  const { admin, token, expiresAt } = await loginAdmin(data, req);
  res.cookie(env.sessionCookieName, token, sessionCookieOptions(expiresAt));
  res.json({ admin: serializeAdmin(admin), expiresAt, provider: await getProviderSessionSummary() });
});

router.post('/logout', requireAuth, async (req, res) => {
  await logoutAdmin(req);
  res.clearCookie(env.sessionCookieName, clearSessionCookieOptions());
  res.json({ message: 'You have been signed out.' });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({
    admin: serializeAdmin(req.admin),
    expiresAt: req.session.expiresAt,
    provider: await getProviderSessionSummary(),
  });
});

export default router;
