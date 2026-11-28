import { Router } from 'express';
import {
  createOrderHandlers,
  editOrderHandlers,
  recordPaymentHandlers,
  sendOrderHandlers,
} from '../controllers/cashierController.js';

const router = Router();
// [WBS 1.1.1] Create and edit cashier orders.
router.post('/', ...createOrderHandlers);
router.put('/:id', ...editOrderHandlers);


export default router;