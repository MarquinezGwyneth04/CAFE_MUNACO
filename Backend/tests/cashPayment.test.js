import assert from 'node:assert/strict'
import test from 'node:test'
import { getCashPaymentAmounts } from '../services/cashPayment.js'

test('records cash received and change at cent precision', () => {
  assert.deepEqual(getCashPaymentAmounts(500, 340), {
    cash_received: 500,
    change_due: 160,
  })
  assert.deepEqual(getCashPaymentAmounts(340, 340), {
    cash_received: 340,
    change_due: 0,
  })
})

test('rejects cash payments that do not cover the total or use invalid amounts', () => {
  for (const amount of [339.99, -1, 340.001, '500', Number.NaN]) {
    assert.throws(() => getCashPaymentAmounts(amount, 340), {
      status: 400,
      message: 'Cash received must cover the order total.',
    })
  }
})
