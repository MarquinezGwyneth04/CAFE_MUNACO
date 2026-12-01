import { pool } from '../config/db.js';

function asLocalDateTime(value) {
  if (value instanceof Date) return value;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(String(value || ''));
  if (!match) return null;

  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(fraction.padEnd(3, '0')),
  );
  if (
    date.getFullYear() !== Number(year)
    || date.getMonth() !== Number(month) - 1
    || date.getDate() !== Number(day)
    || date.getHours() !== Number(hour)
    || date.getMinutes() !== Number(minute)
    || date.getSeconds() !== Number(second)
  ) return null;
  return date;
}

export function isReservationOverdue(order, now = new Date()) {
  if (order?.order_type !== 'reservation' || order.status !== 'sent' || !order.scheduled_at) return false;
  const scheduledAt = asLocalDateTime(order.scheduled_at);
  const currentTime = asLocalDateTime(now);
  return Boolean(scheduledAt && currentTime && scheduledAt <= currentTime);
}

export async function markOverdueReservations() {
  const [orders] = await pool.query(
    `SELECT id, order_type, status, scheduled_at, NOW() AS database_now
     FROM orders
     WHERE order_type = 'reservation'
       AND scheduled_at IS NOT NULL
       AND status = 'sent'`,
  );
  const overdueIds = orders
    .filter((order) => isReservationOverdue(order, order.database_now))
    .map((order) => order.id);
  if (!overdueIds.length) return 0;

  const [result] = await pool.query(
    `UPDATE orders
     SET status = 'missed'
     WHERE id IN (?)
       AND order_type = 'reservation'
       AND scheduled_at IS NOT NULL
       AND scheduled_at <= NOW()
       AND status = 'sent'`,
    [overdueIds],
  );
  return result.affectedRows;
}
