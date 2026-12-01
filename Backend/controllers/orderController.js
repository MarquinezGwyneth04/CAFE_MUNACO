import {
  createOwnerApprovalToken,
  hashOwnerApprovalToken,
  verifyOwnerPin,
  assertKitchenCancellationApproval,
} from '../services/orderCancellationAuthorization.js';
import {
  assertKitchenOrderEditApproval,
  createKitchenOrderEditApproval,
  hasSameOrderTotal,
} from '../services/orderEditAuthorization.js';
import { Router } from 'express';
import { getRouteHandlerChain } from './routeHandlers.js';
import { pool } from '../config/db.js';
import { requireRole } from '../middleware/auth.js';
import { wrap, httpError, isBlank } from '../utils/http.js';
import { logActivity } from '../services/activityService.js';
import { findActiveOwnerPinHashes } from '../models/userModel.js';
import { ORDER_SELECT, loadOrderItems, syncOrderItems } from '../models/orderModel.js';
import {
  isKitchenVisibleStatus,
  KITCHEN_VISIBLE_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
  normalizeScheduledAt,
  stripOrderPrices,
  validateOrder,
} from '../services/orderService.js';
import {
  deductOrderIngredients,
  restockOrderIngredients,
  snapshotOrderRecipe,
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
      where.push(`o.status IN (?)
        AND (o.status <> 'cancelled' OR EXISTS (
          SELECT 1 FROM order_cancellations c
          WHERE c.order_id = o.id AND c.previous_status IN ('sent', 'preparing', 'ready')
        ))`);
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
    if (!order) throw httpError(404, 'Order not found.');
    const [[cancellation]] = await pool.query(
      `SELECT c.reason, c.payment_resolution, c.inventory_resolution, c.previous_status,
              c.requested_by, c.authorized_by, c.created_at,
              cancelled_by.full_name AS cancelled_by_name,
              requested_by.full_name AS requested_by_name,
              authorized_by.full_name AS authorized_by_name
       FROM order_cancellations c
       JOIN users cancelled_by ON cancelled_by.id = c.cancelled_by
       LEFT JOIN users requested_by ON requested_by.id = c.requested_by
       LEFT JOIN users authorized_by ON authorized_by.id = c.authorized_by
       WHERE c.order_id = ?`,
      [order.id]
    );
    if (req.user.role === 'kitchen' && !isKitchenVisibleStatus(order.status, cancellation?.previous_status)) {
      throw httpError(404, 'Order not found.');
    }
    order.items = (await loadOrderItems([order.id])).get(order.id) || [];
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

router.post(
  '/:id/edit/authorize',
  requireRole('kitchen'),
  wrap(async (req, res) => {
    const [[order]] = await pool.query(
      'SELECT id, order_no, status, payment_status FROM orders WHERE id = ?',
      [req.params.id]
    );
    if (!order) throw httpError(404, 'Order not found.');
    if (order.status !== 'sent' || order.payment_status !== 'paid') {
      throw httpError(409, 'Only paid orders that are still waiting to be prepared can be edited.');
    }

    await pool.query(
      'DELETE FROM order_edit_pin_attempts WHERE attempted_at <= NOW() - INTERVAL 1 DAY'
    );
    const [[attempts]] = await pool.query(
      `SELECT COUNT(*) AS attempt_count
       FROM order_edit_pin_attempts
       WHERE requested_by = ? AND attempted_at > NOW() - INTERVAL 15 MINUTE`,
      [req.user.id]
    );
    if (Number(attempts.attempt_count) >= 5) {
      throw httpError(429, 'Too many incorrect PIN attempts. Try again in 15 minutes.');
    }

    const owners = await findActiveOwnerPinHashes();
    if (!owners.length) {
      throw httpError(409, 'An active owner must set an authorization PIN before order edits can be approved.');
    }
    const owner = verifyOwnerPin(req.body?.pin, owners);
    if (!owner) {
      await pool.query('INSERT INTO order_edit_pin_attempts (requested_by) VALUES (?)', [req.user.id]);
      throw httpError(403, 'Owner PIN is incorrect.');
    }

    await pool.query('DELETE FROM order_edit_pin_attempts WHERE requested_by = ?', [req.user.id]);
    await logActivity(owner.id, 'Order edit authorized', `${order.order_no} edit approved for kitchen`);
    res.json({
      approval_token: createKitchenOrderEditApproval(order.id, req.user.id, owner.id),
      expires_in: 300,
    });
  })
);

router.put(
  '/:id/edit',
  requireRole('kitchen'),
  wrap(async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[order]] = await conn.query(
        `SELECT id, order_no, status, payment_status, total, ingredients_deducted_at
         FROM orders WHERE id = ? FOR UPDATE`,
        [req.params.id]
      );
      if (!order) throw httpError(404, 'Order not found.');
      if (order.status !== 'sent' || order.payment_status !== 'paid' || order.ingredients_deducted_at) {
        throw httpError(409, 'Only paid orders that are still waiting to be prepared can be edited.');
      }

      const ownerId = assertKitchenOrderEditApproval(req.user, order.id, req.body?.approval_token);
      const [[owner]] = await conn.query(
        "SELECT id FROM users WHERE id = ? AND role = 'owner' AND is_active = 1",
        [ownerId]
      );
      if (!owner) throw httpError(403, 'The owner who approved this edit is no longer active.');

      const [oldItems] = await conn.query(
        'SELECT id, menu_item_id, item_name, quantity, unit_price, notes FROM order_items WHERE order_id = ?',
        [order.id]
      );
      const preservedUnavailable = new Map();
      oldItems.forEach((item) => {
        if (item.menu_item_id !== null) preservedUnavailable.set(item.menu_item_id, item);
        else preservedUnavailable.set(`row:${item.id}`, item);
      });
      const { header, items: validatedItems } = await validateOrder(
        req.body || {},
        preservedUnavailable,
        conn,
        { checkStock: false, preserveUnchangedWithoutRecipe: true }
      );
      const originalPriceByMenuItem = new Map(
        oldItems
          .filter((item) => item.menu_item_id !== null)
          .map((item) => [Number(item.menu_item_id), Number(item.unit_price)])
      );
      const items = validatedItems.map((item) => (
        originalPriceByMenuItem.has(Number(item.menu_item_id))
          ? { ...item, unit_price: originalPriceByMenuItem.get(Number(item.menu_item_id)) }
          : item
      ));
      const total = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      if (!hasSameOrderTotal(total, order.total)) {
        throw httpError(409, 'Changes must keep the paid order total unchanged.');
      }
      const previousQuantities = new Map();
      const updatedQuantities = new Map();
      for (const item of oldItems) {
        const key = item.menu_item_id == null ? `row:${item.id}` : `menu:${item.menu_item_id}`;
        previousQuantities.set(key, (previousQuantities.get(key) || 0) + Number(item.quantity));
      }
      for (const item of items) {
        const key = item.menu_item_id == null ? `row:${item.id}` : `menu:${item.menu_item_id}`;
        updatedQuantities.set(key, (updatedQuantities.get(key) || 0) + Number(item.quantity));
      }
      const itemQuantitiesChanged = previousQuantities.size !== updatedQuantities.size
        || [...previousQuantities].some(([key, quantity]) => updatedQuantities.get(key) !== quantity);

      await conn.query('UPDATE orders SET ? WHERE id = ?', [header, order.id]);
      await syncOrderItems(conn, order.id, oldItems, items);
      await snapshotOrderRecipe(conn, order.id, { checkStock: itemQuantitiesChanged });
      await logActivity(owner.id, 'Order edit approved', `${order.order_no} kitchen edit approved`, conn);
      await logActivity(req.user.id, 'Order edited', `${order.order_no} updated before preparation`, conn);
      await conn.commit();
      res.json({ id: order.id, order_no: order.order_no });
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
  '/:id/cancel/authorize',
  requireRole('kitchen'),
  wrap(async (req, res) => {
    const [[order]] = await pool.query(
      'SELECT id, status, payment_status FROM orders WHERE id = ?',
      [req.params.id]
    );
    if (!order) throw httpError(404, 'Order not found.');
    if (!['sent', 'preparing', 'ready'].includes(order.status)) {
      throw httpError(409, 'Only active kitchen orders can be cancelled.');
    }

    await pool.query(
      'DELETE FROM order_cancellation_pin_attempts WHERE attempted_at <= NOW() - INTERVAL 1 DAY'
    );
    const [[attempts]] = await pool.query(
      `SELECT COUNT(*) AS attempt_count
       FROM order_cancellation_pin_attempts
       WHERE requested_by = ? AND attempted_at > NOW() - INTERVAL 15 MINUTE`,
      [req.user.id]
    );
    if (Number(attempts.attempt_count) >= 5) {
      throw httpError(429, 'Too many incorrect PIN attempts. Try again in 15 minutes.');
    }

    const owners = await findActiveOwnerPinHashes();
    if (!owners.length) {
      throw httpError(409, 'An active owner must set an authorization PIN before cancellations can be approved.');
    }
    const owner = verifyOwnerPin(req.body?.pin, owners);
    if (!owner) {
      await pool.query('INSERT INTO order_cancellation_pin_attempts (requested_by) VALUES (?)', [req.user.id]);
      throw httpError(403, 'Owner PIN is incorrect.');
    }

    await pool.query('DELETE FROM order_cancellation_pin_attempts WHERE requested_by = ?', [req.user.id]);
    await pool.query('DELETE FROM order_cancellation_approvals WHERE expires_at <= NOW() OR used_at IS NOT NULL');
    const approvalToken = createOwnerApprovalToken();
    await pool.query(
      `INSERT INTO order_cancellation_approvals
         (order_id, requested_by, authorized_by, token_hash, expires_at)
       VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))`,
      [order.id, req.user.id, owner.id, hashOwnerApprovalToken(approvalToken)]
    );
    res.json({
      approval_token: approvalToken,
      expires_in: 300,
      payment_resolution_required: order.payment_status === 'paid',
      inventory_resolution_required: ['preparing', 'ready'].includes(order.status),
    });
  })
);

router.post(
  '/:id/cancel',
  requireRole('cashier', 'owner', 'kitchen'),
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

      const isKitchenRequest = req.user.role === 'kitchen';
      const ownerApproved = req.user.role === 'owner' || isKitchenRequest;
      const cashierDraft = req.user.role === 'cashier' && order.status === 'pending' && order.payment_status === 'unpaid';
      if (!ownerApproved && !cashierDraft) {
        throw httpError(403, 'Only an owner can cancel a paid or kitchen-sent order.');
      }

      let approval = null;
      let authorizedBy = req.user.role === 'owner' ? req.user.id : null;
      if (isKitchenRequest) {
        const approvalToken = String(req.body?.approval_token || '');
        if (!approvalToken || approvalToken.length > 128) {
          throw httpError(403, 'A valid owner PIN approval is required to cancel this order.');
        }
        const [approvals] = await conn.query(
          `SELECT id, order_id, requested_by, authorized_by
           FROM order_cancellation_approvals
           WHERE token_hash = ? AND order_id = ? AND requested_by = ?
             AND expires_at > NOW() AND used_at IS NULL
           FOR UPDATE`,
          [hashOwnerApprovalToken(approvalToken), order.id, req.user.id]
        );
        approval = approvals[0];
        if (!approval) {
          throw httpError(403, 'A valid owner PIN approval is required to cancel this order.');
        }
        const [[authorizingOwner]] = await conn.query(
          'SELECT id, role, is_active FROM users WHERE id = ? FOR UPDATE',
          [approval.authorized_by]
        );
        authorizedBy = assertKitchenCancellationApproval(
          req.user,
          order.id,
          approval,
          authorizingOwner
        );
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

      if (approval) {
        const [consumed] = await conn.query(
          `UPDATE order_cancellation_approvals
           SET used_at = NOW()
           WHERE id = ? AND used_at IS NULL AND expires_at > NOW()`,
          [approval.id]
        );
        if (!consumed.affectedRows) {
          throw httpError(403, 'The owner PIN approval expired. Request approval again.');
        }
      }

      const [updated] = await conn.query(
        "UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = ?",
        [order.id, order.status]
      );
      if (!updated.affectedRows) throw httpError(409, 'This order changed before cancellation. Refresh and try again.');
      await conn.query(
        `INSERT INTO order_cancellations
           (order_id, cancelled_by, requested_by, authorized_by, previous_status, reason, payment_resolution, inventory_resolution)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [order.id, req.user.id, req.user.id, authorizedBy, order.status, reason, paymentResolution, inventoryResolution]
      );
      const inventoryNote = inventoryResolution === 'consumed'
        ? ' (ingredients consumed or wasted)'
        : inventoryResolution === 'restocked'
          ? ' (ingredients fully restocked)'
          : '';
      const activityDetails = `${order.order_no}: ${reason}${paymentResolution === 'refunded' ? ' (refunded)' : paymentResolution === 'not_refunded' ? ' (not refunded)' : ''}${inventoryNote}`.slice(0, 255);
      await logActivity(
        req.user.id,
        req.user.role === 'owner' ? 'Order voided' : 'Order cancelled',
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
