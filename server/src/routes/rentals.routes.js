import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { idParam, parse } from '../lib/validation.js';
import { createRentalSchema, rentalListQuerySchema, updateRentalSchema } from '../validators/schemas.js';
import {
  createRental,
  getRentalById,
  listRentals,
  updateRental,
} from '../services/rental.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const query = parse(rentalListQuerySchema, req.query);
  res.json(await listRentals(query));
});

router.post('/', async (req, res) => {
  const data = parse(createRentalSchema, req.body);
  const rental = await createRental(data, req);
  res.status(201).json({ rental });
});

router.get('/:id', async (req, res) => {
  const rental = await getRentalById(idParam(req));
  res.json({ rental });
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const data = parse(updateRentalSchema, req.body);
  const rental = await updateRental(id, data, req);
  res.json({ rental, message: 'Rental updated.' });
});

export default router;
