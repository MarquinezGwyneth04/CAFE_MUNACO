import assert from 'node:assert/strict'
import test from 'node:test'
import { restockOrderIngredients } from '../services/orderInventoryService.js'

test('restocking a cancelled order does not re-enable a manually unavailable menu item', async () => {
  const statements = []
  const conn = {
    async query(sql) {
      statements.push(sql.replace(/\s+/g, ' ').trim())

      if (sql.includes('SELECT id, item_name FROM order_items')) {
        return [[{ id: 100, item_name: 'Latte' }]]
      }
      if (sql.includes('FROM order_item_ingredients snapshot')) {
        return [[{
          order_item_id: 100,
          ingredient_id: 3,
          ingredient_name: 'Milk',
          quantity_required: 0.1,
          unit_of_measurement: 'kg',
          inventory_unit: 'kg',
          order_quantity: 1,
        }]]
      }
      if (sql.includes('SELECT id, name, unit, quantity FROM inventory_items')) {
        return [[{ id: 3, name: 'Milk', unit: 'kg', quantity: 0 }]]
      }
      return [{ affectedRows: 1 }]
    },
  }

  await restockOrderIngredients(conn, {
    id: 42,
    order_no: 'MUN-00042',
    ingredients_deducted_at: '2026-12-02 12:00:00',
  }, 7)

  assert.ok(statements.some((sql) => sql.startsWith('UPDATE inventory_items SET quantity')))
  assert.ok(statements.some((sql) => sql.startsWith('UPDATE orders SET ingredients_deducted_at')))
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE menu_items SET is_available')), false)
})