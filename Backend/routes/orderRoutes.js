import { Router } from 'express';
import { getOrderHandlerChain } from '../controllers/orderController.js';

const router = Router();
// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.
router.get('/', ...getOrderHandlerChain('get', '/'));
router.get('/:id', ...getOrderHandlerChain('get', '/:id'));
router.post('/:id/cancel', ...getOrderHandlerChain('post', '/:id/cancel'));

export default router;