
import { Router } from 'express';

import { pool } from '../config/db.js';
import { requireRole } from '../middleware/auth.js';
import { wrap, httpError } from '../utils/http.js';

import { ORDER_SELECT, loadOrderItems } from '../models/orderModel.js';
import {
  isKitchenVisibleStatus,

  ORDER_STATUSES,

} from '../services/orderService.js';

const router = Router();


// ======================================================
// WBS 1.2.1 - DISPLAY ORDER LIST AND ORDER DETAILS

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



// WBS 1.2.1 - DISPLAY INDIVIDUAL ORDER DETAILS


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
  })
);

    }
  )
);
