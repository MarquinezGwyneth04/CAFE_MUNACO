import assert from 'node:assert/strict'
import test from 'node:test'
import { hashPassword } from '../services/authService.js'
import {
  assertOwnerCancellationApproval,
  verifyOwnerPin,
} from '../services/orderCancellationAuthorization.js'

const owner = {
  id: 8,
  role: 'owner',
  is_active: 1,
  owner_pin_hash: hashPassword('482951'),
}

test('verifies a valid PIN against an active owner hash', () => {
  assert.equal(verifyOwnerPin('482951', [owner]), owner)
})

test('rejects incorrect, malformed, and inactive owner PINs', () => {
  assert.equal(verifyOwnerPin('123456', [owner]), null)
  assert.equal(verifyOwnerPin('48295x', [owner]), null)
  assert.equal(verifyOwnerPin('482951', [{ ...owner, is_active: 0 }]), null)
})

test('accepts cancellation approval only for its staff requester and order', () => {
  const approval = { order_id: 29, requested_by: 4, authorized_by: owner.id }
  assert.equal(assertOwnerCancellationApproval(
    { id: 4, role: 'kitchen' },
    29,
    approval,
    owner,
  ), owner.id)
  assert.equal(assertOwnerCancellationApproval(
    { id: 4, role: 'cashier' },
    29,
    approval,
    owner,
  ), owner.id)
})

test('rejects direct staff cancellation without a matching owner approval', () => {
  const user = { id: 4, role: 'kitchen' }
  const approval = { order_id: 29, requested_by: 4, authorized_by: owner.id }

  assert.throws(() => assertOwnerCancellationApproval(user, 29, null, null), { status: 403 })
  assert.throws(() => assertOwnerCancellationApproval(user, 30, approval, owner), { status: 403 })
  assert.throws(() => assertOwnerCancellationApproval(
    { id: 5, role: 'kitchen' },
    29,
    approval,
    owner,
  ), { status: 403 })
  assert.throws(() => assertOwnerCancellationApproval(
    user,
    29,
    approval,
    { ...owner, is_active: 0 },
  ), { status: 403 })
})
