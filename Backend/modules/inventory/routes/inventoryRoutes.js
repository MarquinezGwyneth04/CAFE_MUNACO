import { Router } from 'express';
import { getInventoryHandlerChain } from '../controllers/inventoryController.js';

const router = Router();

// [WBS 1 and 2] Shared inventory retrieval routes.
// [WBS 3.1.1] Inventory item CRUD and retrieval.

router.get(
  '/',
  ...getInventoryHandlerChain('get', '/')
);

router.get(
  '/:id',
  ...getInventoryHandlerChain('get', '/:id')
);

router.post(
  '/',
  ...getInventoryHandlerChain('post', '/')
);

router.put(
  '/:id',
  ...getInventoryHandlerChain('put', '/:id')
);

router.delete(
  '/:id',
  ...getInventoryHandlerChain('delete', '/:id')
);

export default router;