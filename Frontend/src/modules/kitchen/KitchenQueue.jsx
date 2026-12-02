import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useFetch } from '../../hooks.js'
import { Empty, ErrorBox, Loading, Modal, PageHeader } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import ActionMenu from '../../components/ActionMenu.jsx'
import { ORDER_TYPES, dateTime, timeAgo, qty } from '../../utils.js'

function capitalizeFirst(value) {
  const name = String(value ?? '')
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : ''
}

function waitTime(value) {
  const timestamp = new Date(value).getTime()
  if (!Number.isFinite(timestamp)) return { label: timeAgo(value), late: false }

  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000))
  if (minutes < 60) return { label: `${minutes} min`, late: false }
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60)
    const remainingMinutes = minutes % 60
    return {
      label: remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`,
      late: true,
    }
  }

  const days = Math.floor(minutes / 1440)
  const remainingHours = Math.floor((minutes % 1440) / 60)
  const remainingMinutes = minutes % 60
  const detail = remainingHours
    ? ` ${remainingHours}h`
    : remainingMinutes
      ? ` ${remainingMinutes}m`
      : ''
  return { label: `${days}d${detail}`, late: true }
}

function orderTypeStyle(value) {
  if (value === 'reservation' || value === 'dine_in' || value === 'takeout') return value
  return 'other'
}

function reservationDateTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return dateTime(value)
  const day = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${day} · ${time}`
}

// One screen for Incoming / Preparing / Ready / History. Only `status` changes.
// [WBS 2.1.1] Display incoming, preparing, and ready orders.
// [WBS 2.1.2] Implement order preparation status updates.
// [WBS 2.1.3] Display kitchen order history.
export default function KitchenQueue({ status, title, empty, history, toolbar }) {
  const navigate = useNavigate()
  const { data, error, loading, reload } = useFetch(`/orders?status=${status}&items=1&sort=${history ? 'newest' : 'oldest'}`, { poll: 10000 })
  const [actionError, setActionError] = useState('')
  const [updatingOrderId, setUpdatingOrderId] = useState(null)
  const [expandedOrders, setExpandedOrders] = useState({})
  const [visibleItemCounts, setVisibleItemCounts] = useState({})
  const ticketGridRef = useRef(null)
  const [cancellationOpen, setCancellationOpen] = useState(false)
  const [cancellationOrder, setCancellationOrder] = useState(null)
  const [cancellationStep, setCancellationStep] = useState('select')
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [cancellationPin, setCancellationPin] = useState('')
  const [cancellationApproval, setCancellationApproval] = useState(null)
  const [cancellationReason, setCancellationReason] = useState('')
  const [paymentResolution, setPaymentResolution] = useState('')
  const [inventoryResolution, setInventoryResolution] = useState('')
  const [cancellationError, setCancellationError] = useState('')
  const [cancellationBusy, setCancellationBusy] = useState(false)
  const [editOrder, setEditOrder] = useState(null)
  const [editPin, setEditPin] = useState('')
  const [editError, setEditError] = useState('')
  const [editBusy, setEditBusy] = useState(false)

  useLayoutEffect(() => {
    if (history || !data?.length) return undefined

    const fitItems = () => {
      const cards = Array.from(ticketGridRef.current?.querySelectorAll('.ticket') || [])
      const counts = {}

      data.forEach((order) => {
        const orderId = String(order.id)
        if (expandedOrders[orderId]) {
          counts[order.id] = order.items.length
          return
        }

        if (window.matchMedia('(max-width: 900px)').matches) {
          counts[order.id] = order.items.length
          return
        }

        const card = cards.find((item) => item.dataset.orderId === orderId)
        const list = card?.querySelector('.ticket-items')
        const measuredList = card?.querySelector('.ticket-items-measure')
        const bottom = card?.querySelector('.ticket-bottom')
        if (!card || !list || !measuredList || !bottom) return

        measuredList.style.width = `${list.getBoundingClientRect().width}px`
        const availableHeight = card.getBoundingClientRect().bottom
          - Number.parseFloat(getComputedStyle(card).borderBottomWidth)
          - bottom.getBoundingClientRect().height
          - list.getBoundingClientRect().top
        const itemHeights = Array.from(measuredList.children, (item) => item.getBoundingClientRect().height)
        const totalItemsHeight = itemHeights.reduce((total, height) => total + height, 0)

        if (totalItemsHeight <= availableHeight) {
          counts[order.id] = order.items.length
          return
        }

        const moreButton = card.querySelector('.ticket-more-measure')
        const moreHeight = moreButton?.getBoundingClientRect().height || 0
        const gap = Number.parseFloat(getComputedStyle(card).rowGap) || 0
        const itemSpace = Math.max(0, availableHeight - moreHeight - gap * 2)
        let fittedHeight = 0
        let fittedCount = 0

        for (const height of itemHeights) {
          if (fittedHeight + height > itemSpace) break
          fittedHeight += height
          fittedCount += 1
        }

        counts[order.id] = Math.max(1, fittedCount)
      })

      setVisibleItemCounts((current) => {
        const changed = Object.entries(counts).some(([id, count]) => current[id] !== count)
        return changed ? { ...current, ...counts } : current
      })
    }

    fitItems()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitItems)
    if (ticketGridRef.current) observer?.observe(ticketGridRef.current)
    ticketGridRef.current?.querySelectorAll('.ticket').forEach((card) => observer?.observe(card))
    window.addEventListener('resize', fitItems)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', fitItems)
    }
  }, [data, expandedOrders, history])

  async function move(order, next) {
    if (updatingOrderId) return
    setActionError('')
    setUpdatingOrderId(order.id)
    try {
      await api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status: next } })
      reload()
    } catch (e) {
      setActionError(e.message)
      reload()
    } finally {
      setUpdatingOrderId(null)
    }
  }

  function openCancellation(order) {
    setCancellationOpen(true)
    setCancellationOrder(order || null)
    setCancellationStep(order ? 'pin' : 'select')
    setSelectedOrderId(order ? String(order.id) : '')
    setCancellationPin('')
    setCancellationApproval(null)
    setCancellationReason('')
    setPaymentResolution('')
    setInventoryResolution('')
    setCancellationError('')
  }

  function closeCancellation() {
    if (cancellationBusy) return
    setCancellationOpen(false)
    setCancellationOrder(null)
    setCancellationApproval(null)
    setCancellationError('')
  }

  function openOrderEdit(order) {
    setEditOrder(order)
    setEditPin('')
    setEditError('')
  }

  function closeOrderEdit() {
    if (editBusy) return
    setEditOrder(null)
    setEditPin('')
    setEditError('')
  }

  async function authorizeOrderEdit(event) {
    event.preventDefault()
    if (!editOrder || editBusy) return
    setEditError('')
    setEditBusy(true)
    try {
      const approval = await api(`/orders/${editOrder.id}/edit/authorize`, {
        method: 'POST',
        body: { pin: editPin },
      })
      const orderId = editOrder.id
      setEditOrder(null)
      setEditPin('')
      navigate(`/orders/${orderId}/edit`, {
        state: {
          ownerEditApprovalToken: approval.approval_token,
          returnTo: '/kitchen/orders?status=sent',
        },
      })
    } catch (e) {
      setEditError(e.message)
    } finally {
      setEditBusy(false)
    }
  }

  function chooseCancellationOrder(event) {
    event.preventDefault()
    const order = data?.find((item) => String(item.id) === String(selectedOrderId))
    if (!order) {
      setCancellationError('Select an order to cancel.')
      return
    }
    setCancellationError('')
    setCancellationOrder(order)
    setCancellationStep('pin')
  }

  async function verifyCancelPin(event) {
    event.preventDefault()
    if (!cancellationOrder || cancellationBusy) return
    setCancellationError('')
    setCancellationBusy(true)
    try {
      const approval = await api(`/orders/${cancellationOrder.id}/cancel/authorize`, {
        method: 'POST',
        body: { pin: cancellationPin },
      })
      setCancellationApproval(approval)
      setCancellationPin('')
      setCancellationStep('confirm')
    } catch (e) {
      setCancellationError(e.message)
    } finally {
      setCancellationBusy(false)
    }
  }

  async function confirmCancellation(event) {
    event.preventDefault()
    if (!cancellationOrder || !cancellationApproval || cancellationBusy) return
    setCancellationError('')
    setCancellationBusy(true)
    try {
      await api(`/orders/${cancellationOrder.id}/cancel`, {
        method: 'POST',
        body: {
          approval_token: cancellationApproval.approval_token,
          reason: cancellationReason,
          ...(cancellationApproval.payment_resolution_required ? { payment_resolution: paymentResolution } : {}),
          ...(cancellationApproval.inventory_resolution_required ? { inventory_resolution: inventoryResolution } : {}),
        },
      })
      setCancellationOpen(false)
      setCancellationOrder(null)
      setCancellationApproval(null)
      reload()
    } catch (e) {
      setCancellationError(e.message)
    } finally {
      setCancellationBusy(false)
    }
  }

  const since = { sent: 'sent_at', preparing: 'preparing_at', ready: 'ready_at', served: 'served_at' }[status]

  return (
    <>
      <PageHeader title={title} />
      {toolbar}
      <ErrorBox message={error || actionError} />
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty>{empty}</Empty> : history ? (
        <div className="table-wrap kitchen-history-wrap">
          <table className="kitchen-history-table">
            <colgroup>
              <col className="kitchen-history-col-order" />
              <col className="kitchen-history-col-customer" />
              <col className="kitchen-history-col-type" />
              <col className="kitchen-history-col-date" />
              <col className="kitchen-history-col-status" />
            </colgroup>
            <thead>
              <tr><th>Order</th><th>Customer</th><th>Order Type</th><th>Date</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.map((o) => (
                <tr
                  key={o.id}
                  className="order-row"
                  tabIndex={0}
                  aria-label={`Open order ${o.order_no}`}
                  onClick={() => navigate(`/orders/${o.id}`, { state: { from: '/kitchen/history' } })}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      navigate(`/orders/${o.id}`, { state: { from: '/kitchen/history' } })
                    }
                  }}
                >
                  <td data-label="Order"><strong>{o.order_no}</strong></td>
                  <td data-label="Customer">{o.customer_name}</td>
                  <td data-label="Order Type">{ORDER_TYPES[o.order_type] || o.order_type}</td>
                  <td data-label="Date">
                    <span className="muted kitchen-history-date">
                      {dateTime(o.status === 'cancelled' ? o.cancelled_at : o.status === 'missed' ? o.scheduled_at : o.served_at)}
                    </span>
                  </td>
                  <td data-label="Status">
                    {o.status === 'missed'
                      ? <div className="kitchen-history-status"><span className="badge badge-cancelled">Missed Reservation</span></div>
                      : o.status === 'cancelled'
                        ? (
                            <div className="kitchen-history-status">
                              <span className="badge badge-cancelled">Cancelled</span>
                            </div>
                          )
                        : (
                            <div className="kitchen-history-status">
                              <span className="badge badge-served">Served</span>
                            </div>
                          )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="tickets" ref={ticketGridRef}>
          {data?.map((o) => {
            const elapsed = waitTime(o[since])
            const typeLabel = ORDER_TYPES[o.order_type] || o.order_type
            const visibleCount = visibleItemCounts[o.id] ?? Math.min(3, o.items.length)
            const cancelMenu = (
              <ActionMenu
                label={`More actions for order ${o.order_no}`}
                title="More actions"
                className="ticket-more-menu"
                triggerClassName="ticket-more-trigger"
                menuClassName="ticket-action-menu"
                trigger={<Icon name="moreVertical" size={19} />}
              >
                <button
                  type="button"
                  className="ticket-action-option"
                  disabled={o.status !== 'sent'}
                  title={o.status === 'sent' ? 'Edit before preparation starts' : 'Orders can only be edited while waiting to be prepared'}
                  onClick={() => openOrderEdit(o)}
                >
                  <Icon name="edit" size={16} /> Edit order
                </button>
                <button type="button" className="ticket-action-option danger" onClick={() => openCancellation(o)}>
                  <Icon name="trash" size={16} /> Cancel order
                </button>
              </ActionMenu>
            )
            return (
              <article
                className={`ticket ticket-clickable ${o.special_requests ? 'has-request' : ''} ${o.order_type === 'reservation' ? 'reservation-ticket' : ''} ${expandedOrders[o.id] ? 'ticket-expanded' : ''}`}
                key={o.id}
                data-order-id={o.id}
                role="link"
                tabIndex={0}
                aria-label={`Open order ${o.order_no}`}
                onClick={(e) => {
                  if (!e.target.closest('button, a, details')) navigate(`/orders/${o.id}`)
                }}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    navigate(`/orders/${o.id}`)
                  }
                }}
              >
                <header className="ticket-header">
                  <div className="ticket-header-row">
                    <Link className="ticket-order-link" to={`/orders/${o.id}`}>
                      <strong className="ticket-order-number">{o.order_no}</strong>
                    </Link>
                    <span className={`ticket-pill ticket-wait-pill${elapsed.late ? ' ticket-wait-pill-late' : ''}`}>
                      <Icon name="clock" size={12} />
                      {elapsed.label}
                    </span>
                  </div>
                  <div className="ticket-header-row">
                    <span className="ticket-customer-name">{capitalizeFirst(o.customer_name)}</span>
                    <span className={`ticket-pill ticket-type-pill ticket-type-pill-${orderTypeStyle(o.order_type)}`}>
                      {typeLabel}
                    </span>
                  </div>
                  {o.scheduled_at && o.order_type === 'reservation' && (
                    <div className="reservation-schedule" aria-label={`Reservation for ${reservationDateTime(o.scheduled_at)}, ${qty(o.guests)} guests`}>
                      <span className="reservation-calendar"><Icon name="calendar" size={16} /></span>
                      <div className="reservation-copy">
                        <strong>FOR RESERVATION</strong>
                        <span>{reservationDateTime(o.scheduled_at)}</span>
                      </div>
                      {o.guests && <span className="reservation-guests">{qty(o.guests)} guests</span>}
                    </div>
                  )}
                  {o.scheduled_at && o.order_type !== 'reservation' && (
                    <p className="ticket-scheduled-details">
                      {typeLabel} for {dateTime(o.scheduled_at)}{o.guests ? ` · ${qty(o.guests)} guests` : ''}
                    </p>
                  )}
                </header>

                {o.special_requests && (
                  <details className="request ticket-special-request">
                    <summary>Special request</summary>
                    <p>{capitalizeFirst(o.special_requests)}</p>
                  </details>
                )}

                <ul className="ticket-items">
                  {o.items.slice(0, expandedOrders[o.id] ? o.items.length : visibleCount).map((i) => (
                    <li key={i.id}>
                      <span className="ticket-qty">{qty(i.quantity)}×</span>
                      <span>{i.item_name}{i.notes && <div className="note">{i.notes}</div>}</span>
                    </li>
                  ))}
                </ul>
                <ul className="ticket-items ticket-items-measure" aria-hidden="true">
                  {o.items.map((i) => (
                    <li key={i.id}>
                      <span className="ticket-qty">{qty(i.quantity)}×</span>
                      <span>{i.item_name}{i.notes && <div className="note">{i.notes}</div>}</span>
                    </li>
                  ))}
                </ul>
                {o.items.length > 3 && (
                  <button type="button" className="link ticket-more ticket-more-measure" tabIndex={-1} aria-hidden="true">
                    + {o.items.length} more
                  </button>
                )}
                {(expandedOrders[o.id] || visibleCount < o.items.length) && (
                  <button
                    type="button"
                    className="link ticket-more"
                    aria-expanded={!!expandedOrders[o.id]}
                    onClick={() => setExpandedOrders((current) => ({ ...current, [o.id]: !current[o.id] }))}
                  >
                    {expandedOrders[o.id] ? 'See less' : `+ ${o.items.length - visibleCount} more`}
                  </button>
                )}

                <div className="ticket-bottom">
                  {status === 'sent' && (
                    <div className="ticket-start-wrapper">
                      <button className="btn ticket-action ticket-start-button" disabled={updatingOrderId !== null} onClick={() => move(o, 'preparing')}>
                        <Icon name="play" size={16} />
                        {updatingOrderId === o.id ? 'Updating...' : 'Start preparing'}
                      </button>
                      {cancelMenu}
                    </div>
                  )}
                  {status === 'preparing' && (
                    <div className="ticket-standard-action-wrapper">
                      <button className="btn btn-primary wide ticket-action" disabled={updatingOrderId !== null} onClick={() => move(o, 'ready')}>
                        {updatingOrderId === o.id ? 'Updating...' : 'Mark as ready'}
                      </button>
                      {cancelMenu}
                    </div>
                  )}
                  {status === 'ready' && (
                    <div className="ticket-waiting-wrapper">
                      <p className="muted ticket-waiting">Waiting for service staff to pick it up.</p>
                      {cancelMenu}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
      {cancellationOpen && (
        <Modal
          title={cancellationStep === 'select' ? 'Select order to cancel' : cancellationStep === 'pin' ? 'Authorization Required' : 'Confirm cancellation'}
          eyebrow={cancellationOrder ? `ORDER ${cancellationOrder.order_no}` : 'CANCEL ORDER'}
          showCloseButton
          onClose={closeCancellation}
        >
          {cancellationStep === 'select' ? (
            <form className="form" onSubmit={chooseCancellationOrder}>
              <ErrorBox message={cancellationError} />
              <label>Order
                <select value={selectedOrderId} onChange={(event) => setSelectedOrderId(event.target.value)} required>
                  <option value="">Choose an order</option>
                  {(data || []).map((order) => (
                    <option key={order.id} value={order.id}>{order.order_no} - {capitalizeFirst(order.customer_name)}</option>
                  ))}
                </select>
              </label>
              <div className="form-actions">
                <button className="btn btn-danger" disabled={!data?.length}>Continue</button>
                <button type="button" className="btn" onClick={closeCancellation}>Cancel</button>
              </div>
            </form>
          ) : cancellationStep === 'pin' ? (
            <form className="form" onSubmit={verifyCancelPin}>
              <ErrorBox message={cancellationError} />
              <p>Enter the authorization PIN to proceed with this action.</p>
              <label>Authorization PIN
                <input type="password" inputMode="numeric" pattern="[0-9]{4,12}" maxLength={12}
                  value={cancellationPin} onChange={(event) => setCancellationPin(event.target.value)}
                  autoComplete="off" autoFocus placeholder="PIN" required
                />
              </label>
              <div className="form-actions">
                <button className="btn btn-primary" disabled={cancellationBusy}>{cancellationBusy ? 'Verifying...' : 'Verify PIN'}</button>
                <button type="button" className="btn" disabled={cancellationBusy} onClick={closeCancellation}>Cancel</button>
              </div>
            </form>
          ) : (
            <form className="form" onSubmit={confirmCancellation}>
              <ErrorBox message={cancellationError} />
              <p>Are you sure you want to cancel order {cancellationOrder.order_no}?</p>
              <label>Reason for cancellation
                <textarea value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} maxLength={500} required />
              </label>
              {cancellationApproval?.payment_resolution_required && (
                <label>Payment outcome
                  <select value={paymentResolution} onChange={(event) => setPaymentResolution(event.target.value)} required>
                    <option value="">Choose an outcome</option>
                    <option value="refunded">Customer was refunded</option>
                    <option value="not_refunded">Customer was not refunded</option>
                  </select>
                </label>
              )}
              {cancellationApproval?.inventory_resolution_required && (
                <label>Ingredients used for this order
                  <select value={inventoryResolution} onChange={(event) => setInventoryResolution(event.target.value)} required>
                    <option value="">Choose an outcome</option>
                    <option value="consumed">Consumed or wasted - keep stock deducted</option>
                    <option value="restocked">Fully restocked - add ingredients back to inventory</option>
                  </select>
                </label>
              )}
              <div className="form-actions">
                <button type="button" className="btn" disabled={cancellationBusy} onClick={() => {
                  setCancellationStep('pin')
                  setCancellationApproval(null)
                  setCancellationError('')
                }}>Back</button>
                <button className="btn btn-danger" disabled={cancellationBusy}>
                  {cancellationBusy ? 'Cancelling...' : 'Confirm cancellation'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {editOrder && (
        <Modal
          title="Authorization Required"
          eyebrow={`EDIT ORDER ${editOrder.order_no}`}
          showCloseButton
          onClose={closeOrderEdit}
        >
          <form className="form" onSubmit={authorizeOrderEdit}>
            <ErrorBox message={editError} />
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
              <button className="btn btn-primary" disabled={editBusy}>
                {editBusy ? 'Verifying...' : 'Verify PIN'}
              </button>
              <button type="button" className="btn" disabled={editBusy} onClick={closeOrderEdit}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}