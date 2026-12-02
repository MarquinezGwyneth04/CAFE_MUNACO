import { httpError } from '../utils/http.js';

export function getCashPaymentAmounts(cashReceived, total) {
  const received = Number(cashReceived);
  const receivedCents = Math.round(received * 100);
  const totalCents = Math.round(Number(total) * 100);

  if (
    typeof cashReceived !== 'number'
    || !Number.isFinite(received)
    || !Number.isFinite(totalCents)
    || Math.abs(received * 100 - receivedCents) > 1e-7
    || receivedCents < totalCents
  ) {
    throw httpError(400, 'Cash received must cover the order total.');
  }

  return {
    cash_received: receivedCents / 100,
    change_due: (receivedCents - totalCents) / 100,
  };
}