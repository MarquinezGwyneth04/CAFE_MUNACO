import { Router } from 'express';
import { getOrderHandlerChain } from '../controllers/orderController.js';

const router = Router();

// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.
router.get('/', ...getOrderHandlerChain('get', '/'));
router.get('/:id', ...getOrderHandlerChain('get', '/:id'));
router.patch('/:id/reservation', ...getOrderHandlerChain('patch', '/:id/reservation'));
router.post('/:id/edit/authorize', ...getOrderHandlerChain('post', '/:id/edit/authorize'));
router.put('/:id/edit', ...getOrderHandlerChain('put', '/:id/edit'));
router.post('/:id/cancel/authorize', ...getOrderHandlerChain('post', '/:id/cancel/authorize'));
router.post('/:id/cancel', ...getOrderHandlerChain('post', '/:id/cancel'));

// Shared reads/cancellations for WBS 1.2.1
router.get('/', ...getOrderHandlerChain('get', '/'));

// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.
router.get('/', ...getOrderHandlerChain('get', '/'));
router.get('/:id', ...getOrderHandlerChain('get', '/:id'));

export default router;