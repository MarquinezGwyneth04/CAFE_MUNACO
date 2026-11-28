import { Router } from 'express';
import { getRouteHandlerChain } from './routeHandlers.js';
import { pool } from '../config/db.js';
import { requireRole } from '../middleware/auth.js';
import { wrap, httpError } from '../utils/http.js';
import { logActivity } from '../services/activityService.js';
import { ORDER_SELECT, loadOrderItems } from '../models/orderModel.js';
import {
  isKitchenVisibleStatus,
  KITCHEN_VISIBLE_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
  stripOrderPrices,
} from '../services/orderService.js';
import {
  deductOrderIngredients,
  restockOrderIngredients,
} from '../services/orderInventoryService.js';

const router = Router();

// Shared order implementation used by cashier, kitchen, and owner workflows.
// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.

// ---------------------------------------------------------------- list
// ?status=sent,preparing  ?q=search  ?type=dine_in  ?items=1 (include item lines)  ?sort=oldest
router.get(
  '/',
  requireRole('cashier', 'kitchen', 'owner'),
  wrap(async (req, res) => {
    const where = [];
    const params = [];

    if (req.query.status) {
      const list = String(req.query.status).split(',').filter((s) => ORDER_STATUSES.includes(s));
      if (list.length) {
        where.push('o.status IN (?)');
        params.push(list);
      }
    }

    if (req.user.role === 'kitchen') {
      where.push('o.status IN (?)');
      params.push(KITCHEN_VISIBLE_STATUSES);
    }

    if (req.query.type && ORDER_TYPES.includes(req.query.type)) {
      where.push('o.order_type = ?');
      params.push(req.query.type);
    }

    if (req.query.q) {
      where.push('(o.order_no LIKE ? OR o.customer_name LIKE ?)');
      params.push(`%${req.query.q}%`, `%${req.query.q}%`);
    }

    const direction = req.query.sort === 'oldest' ? 'ASC' : 'DESC';

    const orderClause = req.user.role === 'kitchen' && req.query.sort === 'oldest'
      ? `ORDER BY
          CASE WHEN o.order_type IN ('reservation', 'advance_order') THEN 0 ELSE 1 END ASC,
          CASE WHEN o.order_type IN ('reservation', 'advance_order') THEN COALESCE(o.scheduled_at, o.sent_at, o.created_at)
               ELSE COALESCE(o.sent_at, o.created_at) END ASC,
          o.id ASC`
      : `ORDER BY COALESCE(o.sent_at, o.created_at) ${direction}, o.id ${direction}`;

    const [orders] = await pool.query(
      `${ORDER_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ${orderClause} LIMIT 300`,
      params
    );

    if (req.query.items === '1') {
      const itemMap = await loadOrderItems(orders.map((o) => o.id));
      orders.forEach((o) => (o.items = itemMap.get(o.id) || []));
    }

    res.json(orders.map((o) => stripOrderPrices(o, req.user.role)));
  })
);

// [WBS 1.2.1] Display order list and order details.
// [WBS 2.1.1] Display kitchen-visible orders without prices or payment data.

// ---------------------------------------------------------------- one order
router.get(
  '/:id',
  requireRole('cashier', 'kitchen', 'owner'),
  wrap(async (req, res) => {
    const [rows] = await pool.query(`${ORDER_SELECT} WHERE o.id = ?`, [req.params.id]);

    const order = rows[0];

    if (!order || (req.user.role === 'kitchen' && !isKitchenVisibleStatus(order.status))) {
      throw httpError(404, 'Order not found.');
    }

    order.items = (await loadOrderItems([order.id])).get(order.id) || [];

    const [[cancellation]] = await pool.query(
      `SELECT c.reason, c.payment_resolution, c.inventory_resolution, c.previous_status,
              c.created_at, u.full_name AS cancelled_by_name
       FROM order_cancellations c JOIN users u ON u.id = c.cancelled_by WHERE c.order_id = ?`,
      [order.id]
    );

    order.cancellation = cancellation || null;

    res.json(stripOrderPrices(order, req.user.role));
  })
);

export default router;

// During modular routing, expose the existing handler chains so they are
// registered once under their module route files without copying logic.
export function getOrderHandlerChain(method, path) {
  return getRouteHandlerChain(router, method, path);
}