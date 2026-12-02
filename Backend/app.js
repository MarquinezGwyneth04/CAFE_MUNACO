import 'dotenv/config';
import { pool } from './config/db.js';
import app from './server.js';
import { markOverdueReservations } from './services/reservationService.js';

const port = Number(process.env.PORT || 5000);

try {
  await pool.query('SELECT 1');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS menu_item_ingredients (
      menu_item_id       INT NOT NULL,
      ingredient_id      INT NOT NULL,
      quantity_required  DECIMAL(10,2) NOT NULL,
      unit_of_measurement VARCHAR(20) NOT NULL,
      PRIMARY KEY (menu_item_id, ingredient_id),
      INDEX idx_menu_item_ingredients_ingredient (ingredient_id),
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
      FOREIGN KEY (ingredient_id) REFERENCES inventory_items(id) ON DELETE RESTRICT
    )
  `);
  const [[statusColumn]] = await pool.query("SHOW COLUMNS FROM orders LIKE 'status'");
  if (!statusColumn) throw new Error('The orders table is missing its status column.');
  if (!statusColumn.Type.includes("'missed'")) {
    await pool.query(`
      ALTER TABLE orders
      MODIFY COLUMN status ENUM('pending', 'sent', 'preparing', 'ready', 'served', 'cancelled', 'missed')
      NOT NULL DEFAULT 'pending'
    `);
  }

  const [[ownerPinColumn]] = await pool.query("SHOW COLUMNS FROM users LIKE 'owner_pin_hash'");
  if (!ownerPinColumn) {
    await pool.query('ALTER TABLE users ADD COLUMN owner_pin_hash VARCHAR(255) NULL');
  }

  for (const [column, definition] of [
    ['cash_received', 'DECIMAL(10,2) NULL'],
    ['change_due', 'DECIMAL(10,2) NULL'],
  ]) {
    const [[existingColumn]] = await pool.query(`SHOW COLUMNS FROM orders LIKE '${column}'`);
    if (!existingColumn) {
      await pool.query(`ALTER TABLE orders ADD COLUMN ${column} ${definition}`);
    }
  }

  for (const column of ['requested_by', 'authorized_by']) {
    const [[existingColumn]] = await pool.query(`SHOW COLUMNS FROM order_cancellations LIKE '${column}'`);
    if (!existingColumn) {
      await pool.query(`ALTER TABLE order_cancellations ADD COLUMN ${column} INT(11) NULL`);
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_cancellation_approvals (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id INT(11) NOT NULL,
      requested_by INT(11) NOT NULL,
      authorized_by INT(11) NOT NULL,
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_order_cancellation_approval_token (token_hash),
      KEY idx_order_cancellation_approval_order (order_id, requested_by, expires_at)
    ) ENGINE=InnoDB
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_cancellation_pin_attempts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      requested_by INT(11) NOT NULL,
      attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_order_cancellation_pin_attempts (requested_by, attempted_at)
    ) ENGINE=InnoDB
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_edit_pin_attempts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      requested_by INT(11) NOT NULL,
      attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_order_edit_pin_attempts (requested_by, attempted_at)
    ) ENGINE=InnoDB
  `);
} catch (err) {
  console.error('\nCould not initialize the database: ' + err.message);
  console.error('Check that MySQL is running in the XAMPP Control Panel, the database "cafe_munaco" was imported,');
  console.error('and the values in Backend/.env are right.\n');
  process.exit(1);
}

async function detectMissedReservations() {
  try {
    const updated = await markOverdueReservations();
    if (updated) console.info(`Marked ${updated} overdue reservation(s) as missed.`);
  } catch (err) {
    console.error('Could not detect missed reservations:', err);
  }
}

void detectMissedReservations();
setInterval(detectMissedReservations, 60_000);

app.listen(port, '0.0.0.0', () => console.log(`Cafe Munaco API listening on port ${port}`));