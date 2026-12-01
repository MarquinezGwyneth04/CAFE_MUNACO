import { Router } from 'express';
import { getOrderHandlerChain } from '../controllers/orderController.js';

const router = Router();

// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.
router.get('/', ...getOrderHandlerChain('get', '/'));
router.get('/:id', ...getOrderHandlerChain('get', '/:id'));
router.patch('/:id/reservation', ...getOrderHandlerChain('patch', '/:id/reservation'));

// Shared reads/cancellations for WBS 1.2.1
router.get('/', ...getOrderHandlerChain('get', '/'));

// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.
router.get('/', ...getOrderHandlerChain('get', '/'));
router.get('/:id', ...getOrderHandlerChain('get', '/:id'));

export default router;