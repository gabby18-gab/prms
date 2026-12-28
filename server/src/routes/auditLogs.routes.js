import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { parse } from '../lib/validation.js';
import { auditListQuerySchema } from '../validators/schemas.js';
import { listAuditLogs } from '../services/auditLog.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const query = parse(auditListQuerySchema, req.query);
  res.json(await listAuditLogs(query));
});

export default router;
