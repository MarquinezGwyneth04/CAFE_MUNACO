import { signToken, verifyToken } from './authService.js'
import { httpError } from '../utils/http.js'

const APPROVAL_TTL_SECONDS = 5 * 60

export function createOwnerApprovedOrderEdit(orderId, requestedBy, authorizedBy) {
  return signToken({
    purpose: 'owner-approved-order-edit',
    order_id: Number(orderId),
    requested_by: Number(requestedBy),
    authorized_by: Number(authorizedBy),
  }, APPROVAL_TTL_SECONDS)
}

export function assertOwnerApprovedOrderEdit(user, orderId, token) {
  const approval = verifyToken(token)
  const authorized =
    ['cashier', 'kitchen'].includes(user?.role)
    && approval?.purpose === 'owner-approved-order-edit'
    && Number(approval.order_id) === Number(orderId)
    && Number(approval.requested_by) === Number(user.id)
    && Number.isInteger(Number(approval.authorized_by))

  if (!authorized) {
    throw httpError(403, 'A valid owner PIN approval is required to edit this order.')
  }
  return Number(approval.authorized_by)
}

export function hasSameOrderTotal(first, second) {
  return Math.round(Number(first) * 100) === Math.round(Number(second) * 100)
}