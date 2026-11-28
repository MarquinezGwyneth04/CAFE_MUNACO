import { Router } from 'express';
import { getMenuHandlerChain } from '../controllers/menuController.js';

const router = Router();

// [WBS 1] Register shared menu retrieval endpoints.
// [WBS 2.1.1 - 2.2.1] Register menu-related endpoints.

router.get('/', ...getMenuHandlerChain('get', '/'));
router.get('/:id', ...getMenuHandlerChain('get', '/:id'));

router.post('/', ...getMenuHandlerChain('post', '/'));
router.put('/:id', ...getMenuHandlerChain('put', '/:id'));
router.patch('/:id/availability', ...getMenuHandlerChain('patch', '/:id/availability'));
router.delete('/:id', ...getMenuHandlerChain('delete', '/'));

export default router;
