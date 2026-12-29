import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { idParam, parse } from '../lib/validation.js';
import {
  androidEnrollmentSchema,
  createDeviceSchema,
  deviceListQuerySchema,
  devicePolicySchema,
  updateDeviceSchema,
} from '../validators/schemas.js';
import {
  createDevice,
  getDeviceById,
  listDevices,
  retireDevice,
  updateDevice,
} from '../services/device.service.js';
import { assignPolicyToDevices, unassignDevicePolicy } from '../services/policy.service.js';
import {
  fetchLiveDeviceStatus,
  generateEnrollment,
  refreshDevice,
  syncDevicePolicy,
} from '../services/sync.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const query = parse(deviceListQuerySchema, req.query);
  const result = await listDevices({
    includeArchived: query.includeArchived === 'true',
    provider: query.provider,
    enrollmentStatus: query.enrollmentStatus,
    connectionStatus: query.connectionStatus,
    availability: query.availability,
    search: query.search,
  });
  res.json(result);
});

router.post('/', async (req, res) => {
  const data = parse(createDeviceSchema, req.body);
  const device = await createDevice(data, req);
  res.status(201).json({ device });
});

router.get('/:id', async (req, res) => {
  const device = await getDeviceById(idParam(req));
  res.json({ device });
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const data = parse(updateDeviceSchema, req.body);
  const device = await updateDevice(id, data, req);
  res.json({ device });
});

router.delete('/:id', async (req, res) => {
  const device = await retireDevice(idParam(req), req);
  res.json({ message: 'Device retired from active inventory. Historical records were kept.', device });
});

router.get('/:id/status', async (req, res) => {
  const status = await fetchLiveDeviceStatus(idParam(req), req);
  res.json({ status });
});

router.get('/:id/policies', async (req, res) => {
  const device = await getDeviceById(idParam(req));
  res.json({
    deviceId: device.id,
    deviceCode: device.deviceCode,
    syncStatus: device.policy?.assignment?.syncStatus || 'NOT_CONFIGURED',
    policyAssigned: Boolean(device.policy),
    policy: device.policy,
  });
});

router.put('/:id/policy', async (req, res) => {
  const id = idParam(req);
  const data = parse(devicePolicySchema, req.body);

  if (!data.policyId) {
    const result = await unassignDevicePolicy(id, req);
    const device = await getDeviceById(id);
    res.json({ ...result, device });
    return;
  }

  const assignment = await assignPolicyToDevices(
    data.policyId,
    { deviceIds: [id], syncNow: data.syncNow },
    req,
  );
  const device = await getDeviceById(id);
  res.json({ assignment, device, message: 'Policy assigned to device.' });
});

router.post('/:id/sync', async (req, res) => {
  const result = await syncDevicePolicy(idParam(req), req);
  const device = await getDeviceById(idParam(req));
  res.json({ result, device });
});

router.post('/:id/enrollment', async (req, res) => {
  const data = parse(androidEnrollmentSchema, req.body || {});
  const result = await generateEnrollment(idParam(req), req, { mode: data.mode });
  res.status(result.enrolled ? 200 : 201).json(result);
});

router.post('/:id/enrollment/refresh', async (req, res) => {
  const result = await refreshDevice(idParam(req), req);
  res.json(result);
});

export default router;
