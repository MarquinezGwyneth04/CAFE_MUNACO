import { Router } from 'express';
import { getRouteHandlerChain } from './routeHandlers.js';
import { pool } from '../config/db.js';
import { requireRole } from '../middleware/auth.js';
import { wrap, httpError, isBlank } from '../utils/http.js';
import { logActivity } from '../services/activityService.js';
import { ORDER_SELECT, loadOrderItems } from '../models/orderModel.js';
import {
  isKitchenVisibleStatus,
  KITCHEN_VISIBLE_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
  normalizeScheduledAt,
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
// [WBS 4.3.1] Provide owner order monitoring.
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
// [WBS 4.3.1] Provide owner order monitoring.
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

// Adjust reservation details without changing its items, payment, or status.
router.patch(
  '/:id/reservation',
  requireRole('cashier', 'owner'),
  wrap(async (req, res) => {
    const fields = ['scheduled_at', 'guests', 'table_no', 'special_requests'];
    if (!req.body || fields.some((field) => !Object.prototype.hasOwnProperty.call(req.body, field))) {
      throw httpError(400, 'Provide all reservation details.');
    }

    const scheduledAt = normalizeScheduledAt(req.body.scheduled_at);
    const guests = isBlank(req.body.guests) ? null : Number(req.body.guests);
    if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 500)) {
      throw httpError(400, 'Number of guests must be a whole number from 1 to 500.');
    }
    const tableNo = isBlank(req.body.table_no) ? null : String(req.body.table_no).trim().slice(0, 30);
    const specialRequests = isBlank(req.body.special_requests) ? null : String(req.body.special_requests).trim();

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        `SELECT id, order_no, order_type, status, scheduled_at, guests, table_no, special_requests
         FROM orders WHERE id = ? FOR UPDATE`,
        [req.params.id]
      );
      const order = rows[0];
      if (!order) throw httpError(404, 'Order not found.');
      if (order.order_type !== 'reservation') {
        throw httpError(409, 'Only reservations can be adjusted here.');
      }
      if (!['pending', 'sent', 'preparing', 'ready'].includes(order.status)) {
        throw httpError(409, 'This reservation can no longer be adjusted.');
      }

      const storedSchedule = order.scheduled_at instanceof Date
        ? `${order.scheduled_at.getFullYear()}-${String(order.scheduled_at.getMonth() + 1).padStart(2, '0')}-${String(order.scheduled_at.getDate()).padStart(2, '0')} ${String(order.scheduled_at.getHours()).padStart(2, '0')}:${String(order.scheduled_at.getMinutes()).padStart(2, '0')}`
        : String(order.scheduled_at || '').replace('T', ' ').slice(0, 16);
      const changes = [];
      if (storedSchedule !== scheduledAt) changes.push('scheduled time');
      if ((order.guests == null ? null : Number(order.guests)) !== guests) changes.push('guest count');
      if ((order.table_no || null) !== tableNo) changes.push('table or area');
      if ((order.special_requests || null) !== specialRequests) changes.push('special requests');

      if (changes.length) {
        await conn.query(
          `UPDATE orders
           SET scheduled_at = ?, guests = ?, table_no = ?, special_requests = ?
           WHERE id = ?`,
          [scheduledAt, guests, tableNo, specialRequests, order.id]
        );
        await logActivity(
          req.user.id,
          'Reservation adjusted',
          `${order.order_no}: updated ${changes.join(', ')}`,
          conn
        );
      }

      await conn.commit();
      res.json({ ok: true });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);

// [WBS 1.2.2] Implement cashier cancellation of unpaid pending drafts.
// [WBS 4.3.1] Monitor and cancel orders with payment and inventory resolutions.
// ---------------------------------------------------------------- cancel / void
router.post(
  '/:id/cancel',
  requireRole('cashier', 'owner'),
  wrap(async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        'SELECT id, order_no, status, payment_status, ingredients_deducted_at FROM orders WHERE id = ? FOR UPDATE',
        [req.params.id]
      );
      const order = rows[0];
      if (!order) throw httpError(404, 'Order not found.');
      if (!['pending', 'sent', 'preparing', 'ready'].includes(order.status)) {
        throw httpError(409, 'Served or already cancelled orders cannot be cancelled.');
      }

      const ownerApproved = req.user.role === 'owner';
      const cashierDraft = req.user.role === 'cashier' && order.status === 'pending' && order.payment_status === 'unpaid';
      if (!ownerApproved && !cashierDraft) {
        throw httpError(403, 'Only an owner can cancel a paid or kitchen-sent order.');
      }

      const reason = ownerApproved ? String(req.body?.reason || '').trim() : 'Cancelled by cashier before payment.';
      if (ownerApproved && !reason) throw httpError(400, 'Enter a reason for cancelling this order.');
      if (reason.length > 500) throw httpError(400, 'The cancellation reason must be 500 characters or fewer.');

      const paymentResolution = order.payment_status === 'paid'
        ? String(req.body?.payment_resolution || '')
        : 'not_applicable';
      if (order.payment_status === 'paid' && !['refunded', 'not_refunded'].includes(paymentResolution)) {
        throw httpError(400, 'Choose whether the customer was refunded.');
      }

      const preparationStarted = ['preparing', 'ready'].includes(order.status);
      let inventoryResolution = 'not_applicable';
      if (preparationStarted) {
        inventoryResolution = String(req.body?.inventory_resolution || '');
        if (!['consumed', 'restocked'].includes(inventoryResolution)) {
          throw httpError(400, 'Choose whether prepared ingredients were consumed or fully restocked.');
        }
        if (inventoryResolution === 'consumed') {
          await deductOrderIngredients(conn, order, req.user.id);
        } else {
          await restockOrderIngredients(conn, order, req.user.id);
        }
      }

      await conn.query("UPDATE orders SET status = 'cancelled' WHERE id = ?", [order.id]);
      await conn.query(
        `INSERT INTO order_cancellations
           (order_id, cancelled_by, previous_status, reason, payment_resolution, inventory_resolution)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [order.id, req.user.id, order.status, reason, paymentResolution, inventoryResolution]
      );
      const inventoryNote = inventoryResolution === 'consumed'
        ? ' (ingredients consumed or wasted)'
        : inventoryResolution === 'restocked'
          ? ' (ingredients fully restocked)'
          : '';
      const activityDetails = `${order.order_no}: ${reason}${paymentResolution === 'refunded' ? ' (refunded)' : paymentResolution === 'not_refunded' ? ' (not refunded)' : ''}${inventoryNote}`.slice(0, 255);
      await logActivity(
        req.user.id,
        ownerApproved ? 'Order voided' : 'Order cancelled',
        activityDetails,
        conn
      );
      await conn.commit();
      res.json({ ok: true, status: 'cancelled', payment_resolution: paymentResolution, inventory_resolution: inventoryResolution });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);

export default router;

// During modular routing, expose the existing handler chains so they are
// registered once under their module route files without copying logic.
export function getOrderHandlerChain(method, path) {
  return getRouteHandlerChain(router, method, path);
}
