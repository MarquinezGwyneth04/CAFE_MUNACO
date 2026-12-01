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
