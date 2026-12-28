import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { idParam, parse } from '../lib/validation.js';
import { assignPolicySchema, createPolicySchema, updatePolicySchema } from '../validators/schemas.js';
import {
  assignPolicyToDevices,
  createPolicy,
  deletePolicy,
  getPolicyById,
  listPolicies,
  updatePolicy,
} from '../services/policy.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json(await listPolicies());
});

router.post('/', async (req, res) => {
  const data = parse(createPolicySchema, req.body);
  const policy = await createPolicy(data, req);
  res.status(201).json({ policy });
});

router.get('/:id', async (req, res) => {
  const policy = await getPolicyById(idParam(req));
  res.json({ policy });
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const data = parse(updatePolicySchema, req.body);
  const policy = await updatePolicy(id, data, req);
  res.json({ policy });
});

router.delete('/:id', async (req, res) => {
  const result = await deletePolicy(idParam(req), req);
  res.json({ message: 'Policy deleted.', ...result });
});

router.post('/:id/assign', async (req, res) => {
  const id = idParam(req);
  const data = parse(assignPolicySchema, req.body);
  const assignment = await assignPolicyToDevices(id, data, req);
  res.json({
    message: data.syncNow
      ? `Policy assigned to ${assignment.deviceIds.length} device(s). Synchronization results are included.`
      : `Policy assigned to ${assignment.deviceIds.length} device(s). Synchronize devices to apply it.`,
    assignment,
  });
});

export default router;
