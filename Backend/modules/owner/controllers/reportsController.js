import { Router } from 'express';
import { getRouteHandlerChain } from '../../../controllers/routeHandlers.js';
import { pool } from '../../../config/db.js';
import { requireRole } from '../../../middleware/auth.js';
import { httpError, wrap } from '../../../utils/http.js';

const router = Router();
router.use(requireRole('owner'));

const rows = async (sql, params = []) => (await pool.query(sql, params))[0];

// [WBS 4.2.1] Calculate and display sales summaries and trend charts.
// [WBS 4.2.2] Identify best-selling items and sales by category.
// Sales count only orders that were served.
router.get(
  '/summary',
  wrap(async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const currentYear = new Date().getFullYear();
    const year = req.query.year === undefined ? currentYear : Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > currentYear) {
      throw httpError(400, `Year must be a whole number from 2000 to ${currentYear}.`);
    }
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const month = req.query.month === undefined ? currentMonth : String(req.query.month);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < '2000-01' || month > currentMonth) {
      throw httpError(400, `Month must be between 2000-01 and ${currentMonth}.`);
    }

    const [totals] = await rows(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales
       FROM orders
       WHERE status = 'served'
         AND order_no NOT LIKE 'DEMO-ANALYTICS-%'
         AND served_at >= NOW() - INTERVAL ? DAY`,
      [days]
    );
    const [itemsSold] = await rows(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS items_sold
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status = 'served'
         AND o.order_no NOT LIKE 'DEMO-ANALYTICS-%'
         AND o.served_at >= NOW() - INTERVAL ? DAY`,
      [days]
    );
    const orderTypes = await rows(
      `SELECT order_type, COUNT(*) AS orders
       FROM orders
       WHERE status = 'served'
         AND order_no NOT LIKE 'DEMO-ANALYTICS-%'
         AND served_at >= NOW() - INTERVAL ? DAY
         AND order_type IN ('dine_in', 'takeout', 'reservation')
       GROUP BY order_type
       ORDER BY order_type`,
      [days]
    );

    res.json({
      days,
      year,
      month,
      totals: {
        ...totals,
        items_sold: itemsSold.items_sold,
        order_types: orderTypes,
      },
      overview: (await rows(
        `SELECT COALESCE(SUM(CASE WHEN DATE(served_at) = CURDATE() THEN total ELSE 0 END), 0) AS sales_today,
                COALESCE(SUM(total), 0) AS total_revenue,
                COALESCE(SUM(
                  CASE
                    WHEN served_at >= STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d')
                     AND served_at < DATE_ADD(STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d'), INTERVAL 1 MONTH)
                    THEN total
                    ELSE 0
                  END
                ), 0) AS selected_month_revenue
        FROM orders WHERE status = 'served' AND order_no NOT LIKE 'DEMO-ANALYTICS-%'`,
        [month, month]
      ))[0],
      daily: await rows(
        `SELECT DATE_FORMAT(served_at, '%Y-%m-%d') AS day, COUNT(*) AS orders, SUM(total) AS sales
        FROM orders
        WHERE status = 'served'
          AND order_no NOT LIKE 'DEMO-ANALYTICS-%'
          AND served_at >= NOW() - INTERVAL ? DAY
        GROUP BY day ORDER BY day`,
        [days]
      ),
      top_items: await rows(
        `SELECT oi.item_name, SUM(oi.quantity) AS quantity, SUM(oi.quantity * oi.unit_price) AS sales
        FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status = 'served'
          AND o.order_no NOT LIKE 'DEMO-ANALYTICS-%'
          AND o.served_at >= STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d')
          AND o.served_at < DATE_ADD(STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d'), INTERVAL 1 MONTH)
        GROUP BY oi.item_name ORDER BY quantity DESC LIMIT 8`,
        [month, month]
      ),
      by_category: await rows(
        `SELECT COALESCE(mi.category, 'Uncategorized') AS category,
                SUM(oi.quantity) AS quantity,
                SUM(oi.quantity * oi.unit_price) AS sales
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
         WHERE o.status = 'served'
           AND o.order_no NOT LIKE 'DEMO-ANALYTICS-%'
           AND o.served_at >= STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d')
           AND o.served_at < DATE_ADD(STR_TO_DATE(CONCAT(?, '-01'), '%Y-%m-%d'), INTERVAL 1 MONTH)
         GROUP BY category ORDER BY sales DESC`,
        [month, month]
      ),
      monthly: await rows(
        `SELECT DATE_FORMAT(months.month_start, '%Y-%m') AS period,
                COUNT(o.id) AS orders,
                COALESCE(SUM(o.total), 0) AS sales
         FROM (
           SELECT DATE_ADD(
             STR_TO_DATE(CONCAT(?, '-01-01'), '%Y-%m-%d'),
             INTERVAL month_numbers.month_number MONTH
           ) AS month_start
           FROM (
             SELECT 0 AS month_number UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL
             SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL
             SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL
             SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11
           ) AS month_numbers
         ) AS months
         LEFT JOIN orders o
           ON o.status = 'served'
          AND o.order_no NOT LIKE 'DEMO-ANALYTICS-%'
          AND o.served_at >= months.month_start
          AND o.served_at < DATE_ADD(months.month_start, INTERVAL 1 MONTH)
         GROUP BY months.month_start
         ORDER BY months.month_start`,
        [year]
      ),
      yearly: await rows(
        `SELECT years.calendar_year AS period,
                COUNT(o.id) AS orders,
                COALESCE(SUM(o.total), 0) AS sales
         FROM (
           SELECT YEAR(CURDATE()) - year_offsets.year_offset AS calendar_year
           FROM (
             SELECT 0 AS year_offset UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL
             SELECT 3 UNION ALL SELECT 4
           ) AS year_offsets
         ) AS years
         LEFT JOIN orders o
           ON o.status = 'served'
          AND o.order_no NOT LIKE 'DEMO-ANALYTICS-%'
          AND o.served_at >= STR_TO_DATE(CONCAT(years.calendar_year, '-01-01'), '%Y-%m-%d')
          AND o.served_at < DATE_ADD(
            STR_TO_DATE(CONCAT(years.calendar_year, '-01-01'), '%Y-%m-%d'),
            INTERVAL 1 YEAR
          )
         GROUP BY years.calendar_year
         ORDER BY years.calendar_year`
      ),
    });
  })
);

export default router;

export function getReportsHandlerChain(method, path) { return getRouteHandlerChain(router, method, path); } 