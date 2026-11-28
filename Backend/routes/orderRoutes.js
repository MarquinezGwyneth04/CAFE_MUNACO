import { Router } from 'express';
import { getOrderHandlerChain } from '../controllers/orderController.js';

const router = Router();
// Shared reads/cancellations for WBS 1.2.1
router.get('/', ...getOrderHandlerChain('get', '/'));


export default router;