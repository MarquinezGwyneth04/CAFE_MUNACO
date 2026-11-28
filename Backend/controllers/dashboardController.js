
import { Router } from 'express';
import { getRouteHandlerChain } from './routeHandlers.js';
import { pool } from '../config/db.js';
import { wrap } from '../utils/http.js';

const router = Router();

const one = async (sql, params = []) => {
  const [[row]] = await pool.query(sql, params);
  return Object.values(row)[0];
};

const many = async (sql, params = []) =>
  (await pool.query(sql, params))[0];

// Shared endpoint for cashier and kitchen dashboards.
router.get(
  '/',
  wrap(async (req, res) => {
    const { role } = req.user;

    // [WBS 1.3.1] Display cashier dashboard summary.
    if (role === 'cashier') {
      return res.json({
        stats: {
          today_orders: await one(
            "SELECT COUNT(*) FROM orders WHERE DATE(created_at) = CURDATE() AND status <> 'cancelled'"
          ),
          drafts: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'pending'"
          ),
          in_kitchen: await one(
            "SELECT COUNT(*) FROM orders WHERE status IN ('sent','preparing')"
          ),
          ready: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'ready'"
          ),
        },

        ready_orders: await many(
          `SELECT id, order_no, customer_name, table_no, order_type, ready_at
           FROM orders
           WHERE status = 'ready'
           ORDER BY ready_at`
        ),

        recent_orders: await many(
          `SELECT id, order_no, customer_name, order_type, status, total, created_at
           FROM orders
           ORDER BY created_at DESC
           LIMIT 6`
        ),
      });
    }

    // [WBS 2.3.1] Display kitchen dashboard summary.
    if (role === 'kitchen') {
      return res.json({
        stats: {
          incoming: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'sent'"
          ),
          preparing: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'preparing'"
          ),
          ready: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'ready'"
          ),
          served_today: await one(
            "SELECT COUNT(*) FROM orders WHERE status = 'served' AND DATE(served_at) = CURDATE()"
          ),
        },

        waiting: await many(
          `SELECT id, order_no, customer_name, order_type, table_no,
                  sent_at, special_requests
           FROM orders
           WHERE status = 'sent'
           ORDER BY sent_at
           LIMIT 6`
        ),
      });
    }

    return res.status(403).json({
      message: 'You are not authorized to access this dashboard.',
    });
  })
);

export default router;

export function getDashboardHandlerChain(method, path) {
  return getRouteHandlerChain(router, method, path);
}
