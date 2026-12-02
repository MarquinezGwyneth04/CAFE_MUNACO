import { httpError, isBlank } from '../utils/http.js';
import { findMenuItemsByIds } from '../models/orderModel.js';
import { assertMenuOrderStock } from './orderInventoryService.js';
import { pool } from '../config/db.js';

export const ORDER_STATUSES = ['pending', 'sent', 'preparing', 'ready', 'served', 'cancelled', 'missed'];
export const ORDER_TYPES = ['dine_in', 'takeout', 'reservation', 'buffet', 'birthday', 'special_event', 'advance_order'];
export const KITCHEN_VISIBLE_STATUSES = ['sent', 'preparing', 'ready', 'served', 'missed', 'cancelled'];

const NEEDS_SCHEDULE = ['reservation', 'buffet', 'birthday', 'special_event', 'advance_order'];

const TRANSITIONS = {
  kitchen: { sent: 'preparing', preparing: 'ready' },
  cashier: { ready: 'served' },
};

export function isKitchenVisibleStatus(status, cancellationPreviousStatus) {
  if (!KITCHEN_VISIBLE_STATUSES.includes(status)) return false;
  return status !== 'cancelled' || ['sent', 'preparing', 'ready'].includes(cancellationPreviousStatus);
}

// [WBS 1.2.2] Enforce cashier serving and cancellation transitions.
// [WBS 2.1.2] Enforce kitchen preparation transitions.
export function getAllowedOrderTransition(role, currentStatus) {
  return TRANSITIONS[role]?.[currentStatus];
}

// Kitchen staff must never see prices or totals.
// [WBS 2.1.1] Hide prices and payment fields from kitchen users.
export function stripOrderPrices(order, role) {
  if (role !== 'kitchen') return order;
  const { total, payment_status, payment_method, paid_at, cash_received, change_due, ...rest } = order;
  if (rest.items) rest.items = rest.items.map(({ unit_price, ...item }) => item);
  return rest;
}

export function normalizeScheduledAt(value) {
  if (isBlank(value)) {
    throw httpError(400, 'Set the date and time for this reservation, event or advance order.');
  }
  const raw = String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw);
  if (!match) throw httpError(400, 'Enter a valid scheduled date and time.');
  const [y, mo, d, h, mi] = match.slice(1).map(Number);
  const scheduledDate = new Date(y, mo - 1, d, h, mi);
  if (
    scheduledDate.getFullYear() !== y
    || scheduledDate.getMonth() !== mo - 1
    || scheduledDate.getDate() !== d
    || scheduledDate.getHours() !== h
    || scheduledDate.getMinutes() !== mi
  ) {
    throw httpError(400, 'Enter a valid scheduled date and time.');
  }
  if (scheduledDate <= new Date()) {
    throw httpError(400, 'Scheduled date and time must be in the future.');
  }
  return raw.replace('T', ' ');
}

// Reads the form, checks it, and rebuilds item lines using the real menu prices.
// [WBS 1.1.1] Validate order fields, menu prices, availability, and scheduled times.
export async function validateOrder(
  body,
  preservedUnavailable = new Map(),
  db = pool,
  { checkStock = true, preserveUnchangedWithoutRecipe = false } = {},
) {
  const customer_name = String(body.customer_name || '').trim();
  if (!customer_name) throw httpError(400, 'Enter the customer name.');

  const order_type = body.order_type;
  if (!ORDER_TYPES.includes(order_type)) throw httpError(400, 'Choose an order type.');

  let scheduled_at = null;
  if (NEEDS_SCHEDULE.includes(order_type)) {
    scheduled_at = normalizeScheduledAt(body.scheduled_at);
  }

  const guests = isBlank(body.guests) ? null : Number(body.guests);
  if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 500)) {
    throw httpError(400, 'Number of guests must be a whole number from 1 to 500.');
  }

  const lines = Array.isArray(body.items) ? body.items : [];
  if (!lines.length) throw httpError(400, 'Add at least one item to the order.');

  const ids = lines.map((l) => Number(l.menu_item_id));
  const menu = await findMenuItemsByIds(ids, db);
  const menuById = new Map(menu.map((m) => [m.id, m]));

  const items = lines.map((l) => {
    const m = menuById.get(Number(l.menu_item_id));
    const quantity = Number(l.quantity);
    const notes = isBlank(l.notes) ? null : String(l.notes).trim().slice(0, 255);
    if (!m) {
      const preserved = preservedUnavailable.get(`row:${Number(l.existing_item_id)}`);
      if (!preserved || preserved.menu_item_id !== null || preserved.quantity !== quantity || (preserved.notes || null) !== notes) {
        throw httpError(400, 'One of the items is not on the menu. Remove it or replace it before saving.');
      }
      return preserved;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      throw httpError(400, `Quantity for ${m.name} must be a whole number from 1 to 999.`);
    }
    if (!m.is_available) {
      const preserved = preservedUnavailable.get(m.id);
      if (!preserved || preserved.quantity !== quantity || (preserved.notes || null) !== notes) {
        throw httpError(400, `${m.name} is no longer available. Remove it or replace it before saving.`);
      }
      return { ...preserved, menu_item_id: m.id };
    }
    if (!m.has_recipe) {
      const preserved = preservedUnavailable.get(m.id);
      if (
        preserveUnchangedWithoutRecipe
        && preserved
        && preserved.quantity === quantity
        && (preserved.notes || null) === notes
      ) {
        return { ...preserved, menu_item_id: m.id };
      }
      throw httpError(409, `${m.name} has no inventory recipe yet. Ask an owner to finish its recipe before ordering.`);
    }
    return {
      menu_item_id: m.id,
      item_name: m.name,
      quantity,
      unit_price: m.price,
      notes,
    };
  });
  if (checkStock) await assertMenuOrderStock(items, db);

  return {
    header: {
      customer_name,
      order_type,
      table_no: isBlank(body.table_no) ? null : String(body.table_no).trim().slice(0, 30),
      guests,
      scheduled_at,
      special_requests: isBlank(body.special_requests) ? null : String(body.special_requests).trim(),
    },
    items,
    total: items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0),
  };
}
