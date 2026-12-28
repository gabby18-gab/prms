import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getDashboard } from '../services/dashboard.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json(await getDashboard());
});

export default router;
