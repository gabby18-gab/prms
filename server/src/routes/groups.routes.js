import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { idParam, parse } from '../lib/validation.js';
import { createGroupSchema, updateGroupSchema } from '../validators/schemas.js';
import { createGroup, deleteGroup, getGroupById, listGroups, updateGroup } from '../services/group.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json(await listGroups());
});

router.post('/', async (req, res) => {
  const data = parse(createGroupSchema, req.body);
  const group = await createGroup(data, req);
  res.status(201).json({ group });
});

router.get('/:id', async (req, res) => {
  const group = await getGroupById(idParam(req));
  res.json({ group });
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const data = parse(updateGroupSchema, req.body);
  const group = await updateGroup(id, data, req);
  res.json({ group, message: 'Device group updated.' });
});

router.delete('/:id', async (req, res) => {
  const result = await deleteGroup(idParam(req), req);
  res.json({ message: 'Device group deleted. Member devices were kept.', ...result });
});

export default router;
