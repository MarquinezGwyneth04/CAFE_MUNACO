// Load staff credentials and current session users.
// Persist authenticated profile changes.
// Staff accounts share the same user records.
import { pool } from '../config/db.js';

export async function findById(id) {
  const [rows] = await pool.query(
    'SELECT id, full_name, username, role, is_active FROM users WHERE id = ?',
    [id]
  );
  return rows[0] || null;
}

export async function findForLogin(username) {
  const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
  return rows[0] || null;
}

export async function findPasswordHash(id) {
  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [id]);
  return rows[0]?.password_hash || null;
}

export async function findActiveOwnerPinHashes(excludeId) {
  const exclude = excludeId === undefined ? '' : ' AND id <> ?';
  const params = excludeId === undefined ? [] : [excludeId];
  const [rows] = await pool.query(
    `SELECT id, role, is_active, owner_pin_hash
     FROM users
     WHERE role = 'owner' AND is_active = 1 AND owner_pin_hash IS NOT NULL${exclude}`,
    params
  );
  return rows;
}

export async function updateName(id, name) {
  await pool.query('UPDATE users SET full_name = ? WHERE id = ?', [name, id]);
}

export async function updatePassword(id, passwordHash) {
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
}

export async function updateOwnerPinHash(id, pinHash) {
  const [result] = await pool.query(
    "UPDATE users SET owner_pin_hash = ? WHERE id = ? AND role = 'owner' AND is_active = 1",
    [pinHash, id]
  );
  return result.affectedRows > 0;
}
