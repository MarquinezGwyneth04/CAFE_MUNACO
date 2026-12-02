// [WBS 1.1.1] Persist order items as part of cashier order creation and editing.
// [WBS 1.2.1] Retrieve order line items for shared order details.
import { pool } from '../config/db.js';

// Shared order projection used by cashier, kitchen, and owner order reads.
export const ORDER_SELECT = `
  SELECT o.*, cu.full_name AS created_by_name, ku.full_name AS prepared_by_name,
         (SELECT COALESCE(SUM(quantity), 0) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
         (SELECT c.created_at FROM order_cancellations c WHERE c.order_id = o.id LIMIT 1) AS cancelled_at
  FROM orders o
  JOIN users cu ON cu.id = o.created_by
  LEFT JOIN users ku ON ku.id = o.prepared_by`;

export async function findMenuItemsByIds(ids, db = pool) {
  return (await db.query(
    `SELECT m.id, m.name, m.price, m.is_available,
            EXISTS(SELECT 1 FROM menu_item_ingredients mii WHERE mii.menu_item_id = m.id) AS has_recipe
    FROM menu_items m WHERE m.id IN (?) ORDER BY m.id FOR UPDATE`,
    [ids],
  ))[0];
}

export async function loadOrderItems(orderIds, db = pool) {
  if (!orderIds.length) return new Map();
  const [rows] = await db.query(
    'SELECT id, order_id, menu_item_id, item_name, quantity, unit_price, notes FROM order_items WHERE order_id IN (?) ORDER BY id',
    [orderIds]
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.order_id)) map.set(row.order_id, []);
    map.get(row.order_id).push(row);
  }
  return map;
}

export async function replaceOrderItems(conn, orderId, items) {
  await conn.query('DELETE FROM order_items WHERE order_id = ?', [orderId]);
  await conn.query('INSERT INTO order_items (order_id, menu_item_id, item_name, quantity, unit_price, notes) VALUES ?', [
    items.map((i) => [orderId, i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes]),
  ]);
}

export async function syncOrderItems(conn, orderId, existingItems, items) {
  const existingById = new Map(existingItems.map((item) => [Number(item.id), item]));
  const existingByMenuItem = new Map();
  for (const item of existingItems) {
    if (item.menu_item_id === null) continue;
    const menuItemId = Number(item.menu_item_id);
    if (!existingByMenuItem.has(menuItemId)) existingByMenuItem.set(menuItemId, []);
    existingByMenuItem.get(menuItemId).push(item);
  }

  const retainedIds = new Set();
  for (const item of items) {
    let existing = item.id ? existingById.get(Number(item.id)) : null;
    if (existing && retainedIds.has(Number(existing.id))) existing = null;
    if (!existing && item.menu_item_id !== null) {
      existing = existingByMenuItem.get(Number(item.menu_item_id))
        ?.find((candidate) => !retainedIds.has(Number(candidate.id)));
    }

    if (existing) {
      retainedIds.add(Number(existing.id));
      await conn.query(
        `UPDATE order_items
         SET menu_item_id = ?, item_name = ?, quantity = ?, unit_price = ?, notes = ?
         WHERE id = ? AND order_id = ?`,
        [item.menu_item_id, item.item_name, item.quantity, item.unit_price, item.notes, existing.id, orderId]
      );
    } else {
      await conn.query(
        `INSERT INTO order_items (order_id, menu_item_id, item_name, quantity, unit_price, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, item.menu_item_id, item.item_name, item.quantity, item.unit_price, item.notes]
      );
    }
  }

  const removedIds = existingItems
    .filter((item) => !retainedIds.has(Number(item.id)))
    .map((item) => item.id);
  if (removedIds.length) {
    await conn.query('DELETE FROM order_item_ingredients WHERE order_item_id IN (?)', [removedIds]);
    await conn.query('DELETE FROM order_items WHERE id IN (?) AND order_id = ?', [removedIds, orderId]);
  }
}