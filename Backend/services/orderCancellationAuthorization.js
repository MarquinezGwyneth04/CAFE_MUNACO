import crypto from 'node:crypto'
import { verifyPassword } from './authService.js'
import { httpError } from '../utils/http.js'

export function createOwnerApprovalToken() {
  return crypto.randomBytes(32).toString('base64url')
}

export function hashOwnerApprovalToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function verifyOwnerPin(pin, owners) {
  const value = String(pin ?? '')
  if (!/^\d{4,12}$/.test(value)) return null
  return owners.find((owner) =>
    owner.role === 'owner'
    && Number(owner.is_active) === 1
    && owner.owner_pin_hash
    && verifyPassword(value, owner.owner_pin_hash)
  ) || null
}

export function assertOwnerCancellationApproval(user, orderId, approval, owner) {
  const authorized =
    ['cashier', 'kitchen'].includes(user?.role)
    && approval
    && Number(approval.order_id) === Number(orderId)
    && Number(approval.requested_by) === Number(user.id)
    && owner
    && Number(approval.authorized_by) === Number(owner.id)
    && owner.role === 'owner'
    && Number(owner.is_active) === 1

  if (!authorized) {
    throw httpError(403, 'A valid owner PIN approval is required to cancel this order.')
  }
  return Number(owner.id)
}