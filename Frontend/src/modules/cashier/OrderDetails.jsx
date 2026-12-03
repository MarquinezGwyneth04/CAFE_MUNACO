import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useAuth } from '../../auth-context.jsx'
import { useFetch } from '../../hooks.js'
import { ErrorBox, Loading, Modal, PageHeader } from '../../components/ui.jsx'
import ActionMenu from '../../components/ActionMenu.jsx'
import Icon from '../../components/Icon.jsx'
import { ORDER_TYPES, dateTime, peso, qty } from '../../utils.js'

const STEPS = [
  ['created_at', 'Created'],
  ['sent_at', 'Sent to kitchen'],
  ['preparing_at', 'Preparing'],
  ['ready_at', 'Ready'],
  ['served_at', 'Served'],
]
function elapsedDuration(start, end) {
  const elapsed = new Date(end).getTime() - new Date(start).getTime()
  if (!Number.isFinite(elapsed) || elapsed < 0) return ''

  const totalMinutes = Math.floor(elapsed / 60000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours ? `${hours} h ${minutes} min` : `${totalMinutes} min`
}

function progressTimestamp(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? dateTime(value)
    : date.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function printReceipt() {
  const clearReceiptMode = () => document.body.classList.remove('receipt-printing')
  document.body.classList.add('receipt-printing')
  window.addEventListener('afterprint', clearReceiptMode, { once: true })
  window.print()
}

// Shared by cashier, kitchen, and owner order routes.
// [WBS 1.2.1] Display order list and order details.
// [WBS 1.2.2] Implement serving and cancelling of orders.
// [WBS 2.1.2] Implement order preparation status updates.
// [WBS 4.3.1] Monitor and cancel orders.
export default function OrderDetails() {
  const { id } = useParams()
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { data: o, error, loading, reload } = useFetch(`/orders/${id}`, { poll: 15000 })
  const [actionError, setActionError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelStep, setCancelStep] = useState('confirm')
  const [cancelPin, setCancelPin] = useState('')
  const [cancelApproval, setCancelApproval] = useState(null)
  const [editAuthorizationOpen, setEditAuthorizationOpen] = useState(false)
  const [editPin, setEditPin] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [paymentResolution, setPaymentResolution] = useState('')
  const [inventoryResolution, setInventoryResolution] = useState('')
  const showPrices = user.role !== 'kitchen'
  const autoPrintStarted = useRef(false)

  useEffect(() => {
    if (location.state?.autoPrintReceipt && o && !loading && user.role === 'cashier' && !autoPrintStarted.current) {
      autoPrintStarted.current = true
      setReceiptOpen(true)
      navigate(location.pathname, {
        replace: true,
        state: { ...location.state, autoPrintReceipt: false },
      })
    }
  }, [location, loading, navigate, o, user.role])

  useEffect(() => {
    if (!receiptOpen || !autoPrintStarted.current) return undefined
    const timer = window.setTimeout(() => {
      printReceipt()
      autoPrintStarted.current = false
    }, 0)
    return () => window.clearTimeout(timer)
  }, [receiptOpen])

  async function run(path, options, after) {
    if (actionBusy) return
    setActionError('')
    setActionBusy(true)
    try {
      await api(path, options)
      after ? after() : reload()
    } catch (e) {
      setActionError(e.message)
    } finally {
      setActionBusy(false)
    }
  }
  const setStatus = (status) => run(`/orders/${id}/status`, { method: 'PATCH', body: { status } })

  if (loading && !o) return <Loading />
  if (!o) return <ErrorBox message={error || 'Order not found.'} />

  const cashierCanCancel = user.role === 'cashier' && o.status === 'pending' && o.payment_status === 'unpaid'
  const cashierNeedsCancelApproval = user.role === 'cashier' && ['sent', 'preparing', 'ready'].includes(o.status)
  const cashierCanEditWithApproval = user.role === 'cashier' && o.status === 'sent' && o.payment_status === 'paid'
  const ownerCanCancel = user.role === 'owner' && ['pending', 'sent', 'preparing', 'ready'].includes(o.status)
  const needsPaymentResolution = user.role === 'owner'
    ? o.payment_status === 'paid'
    : Boolean(cancelApproval?.payment_resolution_required)
  const needsInventoryResolution = user.role === 'owner'
    ? ['preparing', 'ready'].includes(o.status)
    : Boolean(cancelApproval?.inventory_resolution_required)
  const paymentMethodLabel = { cash: 'Cash', e_wallet: 'GCash', card: 'Card' }[o.payment_method]

  function openCancellation() {
    setCancelReason('')
    setCancelPin('')
    setCancelApproval(null)
    setPaymentResolution('')
    setInventoryResolution('')
    setActionError('')
    setCancelStep(cashierNeedsCancelApproval ? 'pin' : 'confirm')
    setCancelOpen(true)
  }

  async function verifyCancelPin(event) {
    event.preventDefault()
    if (actionBusy) return
    setActionError('')
    setActionBusy(true)
    try {
      const approval = await api(`/orders/${id}/cancel/authorize`, {
        method: 'POST',
        body: { pin: cancelPin },
      })
      setCancelApproval(approval)
      setCancelPin('')
      setCancelStep('confirm')
    } catch (e) {
      setActionError(e.message)
    } finally {
      setActionBusy(false)
    }
  }

  async function authorizeEdit(event) {
    event.preventDefault()
    if (actionBusy) return
    setActionError('')
    setActionBusy(true)
    try {
      const approval = await api(`/orders/${id}/edit/authorize`, {
        method: 'POST',
        body: { pin: editPin },
      })
      setEditAuthorizationOpen(false)
      setEditPin('')
      navigate(`/orders/${id}/edit`, {
        state: {
          ownerEditApprovalToken: approval.approval_token,
          returnTo: `/orders/${id}`,
        },
      })
    } catch (e) {
      setActionError(e.message)
    } finally {
      setActionBusy(false)
    }
  }

  async function cancelOrder(event) {
    event.preventDefault()
    if (actionBusy) return
    setActionError('')
    setActionBusy(true)
    try {
      const body = {}
      if (user.role === 'owner' || cancelApproval) {
        body.reason = cancelReason
        if (cancelApproval) body.approval_token = cancelApproval.approval_token
        if (needsPaymentResolution) body.payment_resolution = paymentResolution
        if (needsInventoryResolution) body.inventory_resolution = inventoryResolution
      }
      await api(`/orders/${id}/cancel`, { method: 'POST', body })
      setCancelOpen(false)
      setCancelApproval(null)
      reload()
    } catch (e) {
      setActionError(e.message)
    } finally {
      setActionBusy(false)
    }
  }

  const progressSteps = o.status === 'missed'
    ? [
        ...STEPS.slice(0, 2).map(([key, label]) => ({ key, label, at: o[key] })),
        { key: 'missed', label: 'Missed Reservation', at: o.scheduled_at },
      ]
    : [
        ...STEPS.map(([key, label]) => ({ key, label, at: o[key] })),
        ...(o.status === 'cancelled' ? [{ key: 'cancelled', label: 'Cancelled', at: o.cancellation?.created_at }] : []),
      ]
  const currentProgressStep = {
    pending: 'created_at',
    sent: 'sent_at',
    preparing: 'preparing_at',
    ready: 'ready_at',
    served: 'served_at',
    cancelled: 'cancelled',
    missed: 'missed',
  }[o.status]
  const preparingDuration = o.preparing_at && o.ready_at
    ? elapsedDuration(o.preparing_at, o.ready_at)
    : ''
  const backTo = user.role === 'kitchen'
    ? location.state?.from === '/kitchen/history' ? '/kitchen/history' : '/kitchen/orders'
    : '/orders'
  const backLabel = user.role === 'kitchen'
    ? location.state?.from === '/kitchen/history' ? 'Back to Order History' : 'Back to Orders'
    : 'Back to Orders'

  return (
    <div className="order-detail-page">
      <PageHeader
        className="order-details-head order-detail-header"
        title={(
          <span className="order-detail-title">
            <Link className="icon-button order-detail-back" to={backTo} aria-label={backLabel} title={backLabel}>
              <Icon name="arrowLeft" size={18} />
            </Link>
            <span className="order-number">{o.order_no}</span>
          </span>
        )}
      >
        {user.role === 'cashier' && o.status === 'pending' && o.payment_status === 'paid' && <button className="btn btn-primary" disabled={actionBusy} onClick={() => run(`/orders/${id}/send`, { method: 'POST' })}>{actionBusy ? 'Updating...' : 'Send to kitchen'}</button>}
        {user.role === 'cashier' && (
          <button
            type="button"
            className="icon-button"
            aria-label="Print receipt"
            title="Print receipt"
            onClick={() => setReceiptOpen(true)}
          >
            <Icon name="printer" size={18} />
          </button>
        )}
        {(cashierCanCancel || cashierNeedsCancelApproval || cashierCanEditWithApproval || ownerCanCancel) && (
          <ActionMenu
            label={`More actions for order ${o.order_no}`}
            title="More actions"
            className="page-more-menu"
            triggerClassName="page-more-trigger"
            menuClassName="page-action-menu"
            trigger={<Icon name="moreVertical" size={20} />}
          >
            {cashierCanCancel && (
              <Link className="page-action-option" to={`/orders/${o.id}/edit`}>
                <Icon name="edit" size={16} /> Edit order
              </Link>
            )}
            {cashierCanEditWithApproval && (
              <button type="button" className="page-action-option" onClick={() => {
                setEditPin('')
                setActionError('')
                setEditAuthorizationOpen(true)
              }}>
                <Icon name="edit" size={16} /> Edit order
              </button>
            )}
            <button
              type="button"
              className="page-action-option danger"
              onClick={openCancellation}
            >
              <Icon name="trash" size={16} /> Cancel order
            </button>
          </ActionMenu>
        )}
        {user.role === 'kitchen' && o.status === 'sent' && <button className="btn btn-primary" disabled={actionBusy} onClick={() => setStatus('preparing')}>{actionBusy ? 'Updating...' : 'Start preparing'}</button>}
        {user.role === 'kitchen' && o.status === 'preparing' && <button className="btn btn-primary" disabled={actionBusy} onClick={() => setStatus('ready')}>{actionBusy ? 'Updating...' : 'Mark as ready'}</button>}
      </PageHeader>

      <ErrorBox message={actionError} />
      {cancelOpen && (
        <Modal
          title={cancelStep === 'pin' ? 'Authorization Required' : 'Cancel order'}
          eyebrow="ORDER CANCELLATION"
          showCloseButton
          onClose={() => setCancelOpen(false)}
        >
          <form className="form" onSubmit={cancelStep === 'pin' ? verifyCancelPin : cancelOrder}>
            <ErrorBox message={actionError} />
            {cancelStep === 'pin' ? (
              <>
                <p>Enter the authorization PIN to proceed with this action.</p>
                <label>Authorization PIN
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,12}"
                    maxLength={12}
                    value={cancelPin}
                    onChange={(event) => setCancelPin(event.target.value)}
                    autoComplete="off"
                    autoFocus
                    placeholder="PIN"
                    required
                  />
                </label>
                <div className="form-actions">
                  <button className="btn btn-primary" disabled={actionBusy}>
                    {actionBusy ? 'Verifying...' : 'Verify PIN'}
                  </button>
                  <button type="button" className="btn" disabled={actionBusy} onClick={() => setCancelOpen(false)}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
            {(user.role === 'owner' || cancelApproval) && (
              <label>Reason for cancellation
                <textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} maxLength={500} required />
              </label>
            )}
            {needsPaymentResolution && (
              <label>Payment outcome
                <select value={paymentResolution} onChange={(event) => setPaymentResolution(event.target.value)} required>
                  <option value="">Choose an outcome</option>
                  <option value="refunded">Customer was refunded</option>
                  <option value="not_refunded">Customer was not refunded</option>
                </select>
              </label>
            )}
            {needsInventoryResolution && (
              <label>Ingredients used for this order
                <select value={inventoryResolution} onChange={(event) => setInventoryResolution(event.target.value)} required>
                  <option value="">Choose an outcome</option>
                  <option value="consumed">Consumed or wasted — keep stock deducted</option>
                  <option value="restocked">Fully restocked — add ingredients back to inventory</option>
                </select>
              </label>
            )}
            {needsInventoryResolution && (
              <p className="muted">Choose “Fully restocked” only if all deducted ingredients were safely returned to inventory.</p>
            )}
            {cashierCanCancel && <p className="muted">This unpaid draft has not been sent to the kitchen.</p>}
            <div className="form-actions">
              {cancelApproval && (
                <button type="button" className="btn" disabled={actionBusy} onClick={() => {
                  setCancelStep('pin')
                  setCancelApproval(null)
                  setActionError('')
                }}>
                  Back
                </button>
              )}
              <button className="btn btn-primary" disabled={actionBusy}>
                {actionBusy ? 'Cancelling...' : 'Confirm cancellation'}
              </button>
              <button type="button" className="btn" disabled={actionBusy} onClick={() => setCancelOpen(false)}>Keep order</button>
            </div>
              </>
            )}
          </form>
        </Modal>
      )}
      {editAuthorizationOpen && (
        <Modal
          title="Authorization Required"
          eyebrow={`EDIT ORDER ${o.order_no}`}
          showCloseButton
          onClose={() => setEditAuthorizationOpen(false)}
        >
          <form className="form" onSubmit={authorizeEdit}>
            <ErrorBox message={actionError} />
            <p>Enter the authorization PIN to proceed with this action.</p>
            <label>Authorization PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,12}"
                maxLength={12}
                value={editPin}
                onChange={(event) => setEditPin(event.target.value)}
                autoComplete="off"
                autoFocus
                placeholder="PIN"
                required
              />
            </label>
            <div className="form-actions">
              <button className="btn btn-primary" disabled={actionBusy}>
                {actionBusy ? 'Verifying...' : 'Verify PIN'}
              </button>
              <button type="button" className="btn" disabled={actionBusy} onClick={() => setEditAuthorizationOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      {user.role === 'cashier' && o.status === 'pending' && o.payment_status === 'paid' && <p className="muted">This draft is paid and locked. Send it to the kitchen to continue.</p>}

      <section className="panel order-progress-panel order-detail-progress" aria-label="Order progress">
        <ol className="order-detail-steps" style={{ gridTemplateColumns: `repeat(${progressSteps.length}, minmax(0, 1fr))` }}>
          {progressSteps.map(({ key, label, at }) => {
            const isCurrent = key === currentProgressStep
            const isExceptional = key === 'cancelled' || key === 'missed'
            return (
              <li
                key={key}
                className={`order-detail-step${at ? ' is-complete' : ''}${isCurrent ? ' is-current' : ''}${isExceptional ? ` ${key}-step` : ''}`}
              >
                <span className="order-detail-step-marker">{isExceptional ? '×' : at ? '✓' : ''}</span>
                <span className="order-detail-step-label">{label}</span>
                <span className="order-detail-step-time">{at ? progressTimestamp(at) : key === 'cancelled' ? '—' : 'Waiting'}</span>
                {key === 'preparing_at' && preparingDuration && (
                  <span className="order-detail-step-duration">took {preparingDuration}</span>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <div className="order-detail-grid">
        <section className="panel order-items-panel order-detail-items">
          <header className="order-items-heading">
            <div>
              <h2>Order items</h2>
              <span className="muted">{qty(o.items.reduce((sum, item) => sum + Number(item.quantity), 0))} items</span>
            </div>
          </header>
          <ul className="order-detail-items-list">
            {o.items.map((i) => (
              <li key={i.id} className="order-detail-item">
                <div className="order-detail-item-copy">
                  <strong className="order-detail-item-name">{qty(i.quantity)} × {i.item_name}</strong>
                  {i.notes && <span className="order-detail-item-notes">{i.notes}</span>}
                </div>
                {showPrices && <span className="order-detail-item-subtotal">{peso(i.quantity * i.unit_price)}</span>}
              </li>
            ))}
          </ul>
          {showPrices && (
            <footer className="order-detail-items-total">
              <span>Order total</span>
              <strong>{peso(o.total)}</strong>
            </footer>
          )}
        </section>

        <section className="panel order-info-panel order-detail-customer">
          <h2>Customer</h2>
          <p className="order-detail-customer-name">{o.customer_name}</p>
          <dl className="facts order-info-facts order-detail-facts">
            <div><dt>Type</dt><dd>{ORDER_TYPES[o.order_type] || o.order_type}</dd></div>
            {o.table_no && <div><dt>Table / area</dt><dd>{o.table_no}</dd></div>}
            {Number(o.guests) > 0 && <div><dt>Guests</dt><dd>{qty(o.guests)}</dd></div>}
            {o.scheduled_at && <div><dt>Scheduled for</dt><dd>{dateTime(o.scheduled_at)}</dd></div>}
            <div><dt>Taken by</dt><dd>{o.created_by_name || '—'}</dd></div>
            <div><dt>Prepared by</dt><dd>{o.prepared_by_name || '—'}</dd></div>
            {user.role !== 'kitchen' && (
              <div>
                <dt>Payment</dt>
                <dd>
                  <span className={`order-detail-payment${o.payment_status === 'paid' ? ' is-paid' : ''}`}>
                    {o.payment_status === 'paid' ? `Paid · ${paymentMethodLabel || o.payment_method}` : 'Unpaid'}
                  </span>
                </dd>
              </div>
            )}
            <div className="order-detail-special-requests">
              <details className="order-detail-request-details">
                <summary>Special requests</summary>
                <p>{o.special_requests || '—'}</p>
              </details>
            </div>
          </dl>
          {o.status === 'cancelled' && (
            <details className="order-extra-note">
              <summary>Cancellation details</summary>
              <p>{o.cancellation?.reason || 'This order was cancelled before cancellation details were recorded.'}</p>
              {o.cancellation && <p className="muted">Cancelled by {o.cancellation.cancelled_by_name} · {dateTime(o.cancellation.created_at)}</p>}
              {o.cancellation?.requested_by_name && o.cancellation?.authorized_by_name && (
                <p className="muted">Requested by {o.cancellation.requested_by_name} · Authorized by {o.cancellation.authorized_by_name}</p>
              )}
              {o.payment_status === 'paid' && o.cancellation && (
                <p>Payment outcome: {o.cancellation.payment_resolution === 'refunded' ? 'Refunded' : 'Not refunded'}</p>
              )}
              {o.cancellation?.inventory_resolution && o.cancellation.inventory_resolution !== 'not_applicable' && (
                <p>Ingredients: {o.cancellation.inventory_resolution === 'restocked' ? 'fully restocked' : 'consumed or wasted'}</p>
              )}
            </details>
          )}
        </section>
      </div>

      {user.role === 'cashier' && o.status === 'ready' && (
        <footer className="order-detail-sticky">
          <div className="order-detail-sticky-total">
            <span>Order total</span>
            <strong>{peso(o.total)}</strong>
          </div>
          <button className="btn btn-primary" disabled={actionBusy} onClick={() => setStatus('served')}>
            {actionBusy ? 'Updating...' : 'Mark as served'}
          </button>
        </footer>
      )}
      {receiptOpen && user.role !== 'kitchen' && (
        <Modal
          title="Receipt"
          eyebrow={o.payment_status === 'paid' ? 'Payment complete' : 'Payment pending'}
          className="receipt-modal"
          showCloseButton
          onClose={() => setReceiptOpen(false)}
        >
          <div className="receipt-document">
            <header className="receipt-brand">
              <span className="receipt-brand-icon"><Icon name="cup" size={23} /></span>
              <div><strong>Cafe Munaco</strong><span>Madalunot, Calaca, Batangas</span></div>
            </header>
            <dl className="receipt-meta">
              <div><dt>Order</dt><dd>{o.order_no}</dd></div>
              <div><dt>Date</dt><dd>{new Date(o.paid_at || o.created_at).toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</dd></div>
              <div><dt>Cashier</dt><dd>{o.created_by_name}</dd></div>
              <div><dt>Type</dt><dd>{ORDER_TYPES[o.order_type]}</dd></div>
            </dl>
            <table className="receipt-items">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {o.items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.item_name}</td>
                    <td className="num">{qty(item.quantity)}</td>
                    <td className="num">{peso(item.quantity * item.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="receipt-totals">
              <div><span>Subtotal</span><strong>{peso(o.total)}</strong></div>
              <div className="receipt-total"><span>Total</span><strong>{peso(o.total)}</strong></div>
              {o.payment_status === 'paid' && o.payment_method === 'cash' && o.cash_received != null ? (
                <>
                  <div><span>Cash received</span><strong>{peso(o.cash_received)}</strong></div>
                  <div><span>Change</span><strong>{peso(o.change_due)}</strong></div>
                </>
              ) : (
                <div>
                  <span>{o.payment_status === 'paid' ? `Paid · ${o.payment_method?.replace('_', '-')}` : 'Payment due'}</span>
                  <strong>{o.payment_status === 'paid' ? peso(o.total) : '—'}</strong>
                </div>
              )}
            </div>
            <p className="receipt-thanks">Thank you for visiting Cafe Munaco.</p>
          </div>
          <footer className="receipt-actions">
            <button type="button" className="btn" onClick={printReceipt}>Print receipt</button>
          </footer>
        </Modal>
      )}

    </div>
  )
}