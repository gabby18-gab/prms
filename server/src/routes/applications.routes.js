import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { parse } from '../lib/validation.js';
import { createApplicationSchema } from '../validators/schemas.js';
import { ConflictError } from '../lib/errors.js';
import { writeAudit } from '../lib/audit.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  const applications = await prisma.application.findMany({
    orderBy: { appName: 'asc' },
    include: { _count: { select: { policyApplications: true } } },
  });
  res.json({
    items: applications.map((app) => ({
      id: app.id,
      packageName: app.packageName,
      appName: app.appName,
      category: app.category,
      description: app.description,
      policyUsageCount: app._count.policyApplications,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    })),
    total: applications.length,
  });
});

router.post('/', async (req, res) => {
  const data = parse(createApplicationSchema, req.body);
  const duplicate = await prisma.application.findUnique({ where: { packageName: data.packageName } });
  if (duplicate) throw new ConflictError('An application with this package name already exists in the catalog.');

  const application = await prisma.application.create({
    data: {
      packageName: data.packageName,
      appName: data.appName,
      category: data.category || null,
      description: data.description || null,
    },
  });

  await writeAudit({
    adminId: req.admin.id,
    action: 'APPLICATION_CREATED',
    entityType: 'application',
    entityId: application.id,
    description: `Added application "${application.appName}" (${application.packageName}) to the catalog.`,
    metadata: { packageName: application.packageName, appName: application.appName },
    req,
  });

  res.status(201).json({ application });
});

export default router;
