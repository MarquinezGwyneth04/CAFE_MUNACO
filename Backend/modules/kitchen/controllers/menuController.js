import { Router } from 'express';
import { getRouteHandlerChain } from '../../../controllers/routeHandlers.js';
import { pool } from '../../../config/db.js';
import { requireRole } from '../../../middleware/auth.js';
import { wrap, httpError } from '../../../utils/http.js';
import { logActivity } from '../../../services/activityService.js';
import { getMenuInventoryAvailability } from '../../../services/orderInventoryService.js';

const router = Router();

// [WBS 2.2.1] Validate menu item details.
function validateMenuItem(body = {}) {
  const name = String(body.name || '').trim();
  const category = String(body.category || '').trim();
  const price = Number(body.price);
  const is_available = body.is_available === undefined ? true : body.is_available;

  if (name.length < 2 || name.length > 100) {
    throw httpError(400, 'Item name must be 2 to 100 characters.');
  }

  if (category.length < 2 || category.length > 50) {
    throw httpError(400, 'Category must be 2 to 50 characters.');
  }

  if (
    !Number.isFinite(price) ||
    price < 0 ||
    price > 99999999.99 ||
    Math.round(price * 100) / 100 !== price
  ) {
    throw httpError(400, 'Enter a valid price with up to two decimal places.');
  }

  if (typeof is_available !== 'boolean') {
    throw httpError(400, 'Choose whether the item is available.');
  }

  return { name, category, price, is_available };
}

// [WBS 1] Retrieve menu items and their inventory-based availability.
router.get(
  '/',
  wrap(async (req, res) => {
    const [rows] = await pool.query(
      `SELECT m.id, m.name, m.category, m.price, m.is_available,
              EXISTS(
                SELECT 1
                FROM menu_item_ingredients mii
                WHERE mii.menu_item_id = m.id
              ) AS has_recipe
       FROM menu_items m
       ORDER BY m.category, m.name`
    );

    const availability = await getMenuInventoryAvailability(rows, pool);

    res.json(
      rows.map((item) => ({
        ...item,
        ...availability.get(Number(item.id)),
      }))
    );
  })
);

// [WBS 1] Retrieve a specific menu item.
router.get(
  '/:id',
  requireRole('owner', 'kitchen'),
  wrap(async (req, res) => {
    const [[item]] = await pool.query(
      'SELECT id, name, category, price, is_available FROM menu_items WHERE id = ?',
      [req.params.id]
    );

    if (!item) {
      throw httpError(404, 'Menu item not found.');
    }

    res.json(item);
  })
);

// [WBS 2.2.1] Create a menu item.
router.post(
  '/',
  requireRole('owner', 'kitchen'),
  wrap(async (req, res) => {
    const { name, category, price, is_available } = validateMenuItem(req.body);

    const [result] = await pool.query(
      `INSERT INTO menu_items (name, category, price, is_available)
       VALUES (?, ?, ?, ?)`,
      [name, category, price, is_available ? 1 : 0]
    );

    await logActivity(
      req.user.id,
      'Menu item added',
      `${name} added to ${category}`
    );

    res.status(201).json({ id: result.insertId });
  })
);

// [WBS 2.2.1] Update a menu item.
router.put(
  '/:id',
  requireRole('owner', 'kitchen'),
  wrap(async (req, res) => {
    const { name, category, price, is_available } = validateMenuItem(req.body);

    const [[existing]] = await pool.query(
      'SELECT id FROM menu_items WHERE id = ?',
      [req.params.id]
    );

    if (!existing) {
      throw httpError(404, 'Menu item not found.');
    }

    await pool.query(
      `UPDATE menu_items
       SET name = ?, category = ?, price = ?, is_available = ?
       WHERE id = ?`,
      [name, category, price, is_available ? 1 : 0, req.params.id]
    );

    await logActivity(
      req.user.id,
      'Menu item edited',
      `${name} updated`
    );

    res.json({ ok: true });
  })
);

// [WBS 2.2.1] Update menu item availability.
router.patch(
  '/:id/availability',
  requireRole('owner', 'kitchen'),
  wrap(async (req, res) => {
    if (typeof req.body?.is_available !== 'boolean') {
      throw httpError(400, 'Choose whether the item is available.');
    }

    const [[item]] = await pool.query(
      'SELECT id, name FROM menu_items WHERE id = ?',
      [req.params.id]
    );

    if (!item) {
      throw httpError(404, 'Menu item not found.');
    }

    await pool.query(
      'UPDATE menu_items SET is_available = ? WHERE id = ?',
      [req.body.is_available ? 1 : 0, req.params.id]
    );

    await logActivity(
      req.user.id,
      req.body.is_available ? 'Menu item available' : 'Menu item unavailable',
      item.name
    );

    res.json({ ok: true });
  })
);

// [WBS 2.2.1] Delete a menu item.
router.delete(
  '/:id',
  requireRole('owner', 'kitchen'),
  wrap(async (req, res) => {
    const [[item]] = await pool.query(
      'SELECT id, name FROM menu_items WHERE id = ?',
      [req.params.id]
    );

    if (!item) {
      throw httpError(404, 'Menu item not found.');
    }

    await pool.query(
      'DELETE FROM menu_items WHERE id = ?',
      [req.params.id]
    );

    await logActivity(
      req.user.id,
      'Menu item deleted',
      item.name
    );

    res.json({ ok: true });
  })
);

export default router;

export function getMenuHandlerChain(method, path) {
  return getRouteHandlerChain(router, method, path);
}
