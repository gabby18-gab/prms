import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { AppError, ValidationError } from './lib/errors.js';
import authRoutes from './routes/auth.routes.js';
import devicesRoutes from './routes/devices.routes.js';
import applicationsRoutes from './routes/applications.routes.js';
import policiesRoutes from './routes/policies.routes.js';
import groupsRoutes from './routes/groups.routes.js';
import rentalsRoutes from './routes/rentals.routes.js';
import auditLogsRoutes from './routes/auditLogs.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import settingsRoutes from './routes/settings.routes.js';

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
  handler: (_req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' },
    });
  },
});

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy || false);

  const connectSources = ["'self'", ...env.clientOrigins];
  app.use(
    helmet({
      strictTransportSecurity: env.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: connectSources,
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
        },
      },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin requests and non-browser clients have no Origin header.
        if (!origin || env.clientOrigins.includes(origin)) return callback(null, true);
        return callback(new AppError(403, 'CORS_NOT_ALLOWED', 'This origin is not allowed to access the API.'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Basic CSRF defense in depth: state-changing browser requests must come
  // from a configured frontend origin. Session cookies are also SameSite=Strict.
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin && !env.clientOrigins.includes(origin)) {
      return next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin state changes are not allowed.'));
    }
    return next();
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'connected', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable', time: new Date().toISOString() });
    }
  });

  app.use('/api', apiLimiter);

  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/devices', devicesRoutes);
  app.use('/api/applications', applicationsRoutes);
  app.use('/api/policies', policiesRoutes);
  app.use('/api/groups', groupsRoutes);
  app.use('/api/rentals', rentalsRoutes);
  app.use('/api/audit-logs', auditLogsRoutes);
  app.use('/api/settings', settingsRoutes);

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'API_NOT_FOUND', 'API endpoint not found.')));

  // In production PRMS can serve the built React application from the same origin.
  const indexHtml = path.join(env.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(env.clientDist, { index: false, maxAge: env.isProduction ? '1h' : 0 }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      return res.sendFile(indexHtml);
    });
  }

  // Central error handler. Never leak stack traces, SQL details, or secrets.
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, _next) => {
    if (res.headersSent) return;

    if (error instanceof AppError) {
      return res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }

    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } });
    }
    if (error?.name === 'ZodError') {
      return res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'Validation failed.', details: error.flatten?.().fieldErrors },
      });
    }
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: { code: 'CONFLICT', message: 'A record with one of these unique values already exists.' } });
    }
    if (error?.code === 'P2025' || error?.code === 'P2001') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested record was not found.' } });
    }
    if (error?.code === 'P2003') {
      return res.status(409).json({ error: { code: 'RELATION_CONFLICT', message: 'That change conflicts with a related record.' } });
    }
    if (error?.code === 'P2023') {
      return res.status(400).json({ error: { code: 'INVALID_IDENTIFIER', message: 'Invalid identifier.' } });
    }

    if (req.path !== '/api/health') {
      console.error('[error]', req.method, req.originalUrl, error);
    }
    return res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred. Please try again.' },
    });
  });

  return app;
}

// Keep ValidationError referenced for consumers importing from this module.
export { ValidationError };
