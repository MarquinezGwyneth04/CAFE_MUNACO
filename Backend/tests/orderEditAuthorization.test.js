import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertOwnerApprovedOrderEdit,
  createOwnerApprovedOrderEdit,
  hasSameOrderTotal,
} from '../services/orderEditAuthorization.js'

test('scopes an edit approval to its staff user and order', () => {
  const token = createOwnerApprovedOrderEdit(29, 4, 8)

  assert.equal(assertOwnerApprovedOrderEdit({ id: 4, role: 'kitchen' }, 29, token), 8)
  assert.equal(assertOwnerApprovedOrderEdit({ id: 4, role: 'cashier' }, 29, token), 8)
  assert.throws(() => assertOwnerApprovedOrderEdit({ id: 4, role: 'kitchen' }, 30, token), { status: 403 })
  assert.throws(() => assertOwnerApprovedOrderEdit({ id: 5, role: 'cashier' }, 29, token), { status: 403 })
  assert.throws(() => assertOwnerApprovedOrderEdit({ id: 4, role: 'owner' }, 29, token), { status: 403 })
  assert.throws(() => assertOwnerApprovedOrderEdit({ id: 4, role: 'kitchen' }, 29, 'invalid'), { status: 403 })
})

test('compares order totals at cent precision', () => {
  assert.equal(hasSameOrderTotal(120.001, 120), true)
  assert.equal(hasSameOrderTotal(120, 120.01), false)
})