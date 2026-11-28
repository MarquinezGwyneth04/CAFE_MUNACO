import { Router } from 'express';
import { getRouteHandlerChain } from './routeHandlers.js';
import { pool } from '../config/db.js';
import { wrap } from '../utils/http.js';

const router = Router();

// [WBS 3.3.1] Include low-stock notifications for inventory staff and owner.
router.get(
  '/',
  wrap(async (req, res) => {
    const notes = [];
    const role = req.user.role;

    if (role === 'inventory' || role === 'owner') {
      const [items] = await pool.query(
        `SELECT id, name, unit, quantity, reorder_level
         FROM inventory_items
         WHERE quantity <= reorder_level
         ORDER BY quantity ASC, name
         LIMIT 50`
      );

      items.forEach((item) => notes.push({
        id: stock-${item.id},
        kind: 'stock',
        title: item.quantity <= 0
          ? ${item.name} is out of stock
          : ${item.name} is low,
        message: Stock is ${item.quantity}; reorder level is ${item.reorder_level}.,
        quantity: item.quantity,
        reorder_level: item.reorder_level,
        unit: item.unit,
        to: role === 'owner' ? '/inventory-overview' : '/inventory/low',
        created_at: null,
      }));
    }

    res.json(notes);
  })
);

export default router;

export function getNotificationsHandlerChain(method, path) {
  return getRouteHandlerChain(router, method, path);
}