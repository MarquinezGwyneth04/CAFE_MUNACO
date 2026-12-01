import { UNITS as SHARED_UNITS } from '../../Shared/units.js'

export const UNITS = SHARED_UNITS

export const ROLE_LABEL = {
  cashier: 'Cashier',
  kitchen: 'Kitchen',
  inventory: 'Inventory',
  owner: 'Owner',
}

export const STATUS_LABEL = {
  pending: 'Pending',
  sent: 'Sent',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  cancelled: 'Cancelled',
  missed: 'Missed Reservation',
}

export const ORDER_TYPES = {
  dine_in: 'Dine-in',
  takeout: 'Takeout',
  reservation: 'Reservation',
  buffet: 'Buffet',
  birthday: 'Birthday',
  special_event: 'Special Event',
  advance_order: 'Advance Order',
}

export const INVENTORY_CATEGORIES = [
  'Seafood',
  'Meat',
  'Vegetables',
  'Dairy',
  'Dry Goods',
  'Beverages',
  'Other',
]

export const HAS_TABLE = ['dine_in', 'buffet', 'birthday', 'special_event']
export const NEEDS_SCHEDULE = ['reservation', 'buffet', 'birthday', 'special_event', 'advance_order']

export function formatNumber(value) {
  const number = Number(value)
  return Number.isFinite(number)
    ? number.toLocaleString(undefined, { maximumFractionDigits: 6 })
    : String(value ?? '')
}

export function qty(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return String(value ?? '')
  return number.toLocaleString(undefined, { maximumFractionDigits: 6 })
}

export function peso(value) {
  const number = Number(value)
  return Number.isFinite(number)
    ? new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(number)
    : String(value ?? '')
}

export function formatCurrencyAxis(value) {
  const number = Number(value)
  return Number.isFinite(number)
    ? new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(number)
    : String(value ?? '')
}

export function dateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function dateOnly(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

export function timeAgo(value) {
  if (!value) return ''
  const time = new Date(value).getTime()
  if (!Number.isFinite(time)) return String(value)
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}