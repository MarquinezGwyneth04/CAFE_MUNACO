import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useFetch } from '../../hooks.js'
import { Empty, ErrorBox, Loading, Modal, PageHeader } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { ORDER_TYPES, dateTime, timeAgo, qty } from '../../utils.js'

function displayOrderNumber(value) {
  return `#${String(value ?? '').replace(/^MUN-/i, '').replace(/^#/, '')}`
}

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
  const [cancellationOrder, setCancellationOrder] = useState(null)
  const [cancellationStep, setCancellationStep] = useState('pin')
  const [cancellationPin, setCancellationPin] = useState('')
  const [cancellationApproval, setCancellationApproval] = useState(null)
  const [cancellationReason, setCancellationReason] = useState('')
  const [paymentResolution, setPaymentResolution] = useState('')
  const [inventoryResolution, setInventoryResolution] = useState('')
  const [cancellationError, setCancellationError] = useState('')
  const [cancellationBusy, setCancellationBusy] = useState(false)
  const ticketRefs = useRef(new Map())
  const ticketGridRef = useRef(null)

  useLayoutEffect(() => {
    if (history || !data?.length) return undefined

    const fitItemsToCards = () => {
      const fittedCounts = {}
      data.forEach((order) => {
        if (expandedOrders[order.id] || order.items.length < 5) return
        if (window.matchMedia('(max-width: 900px)').matches) {
          fittedCounts[order.id] = 4
          return
        }
        const card = ticketRefs.current.get(order.id)
        if (card?.classList.contains('reservation-ticket')) {
          fittedCounts[order.id] = 4
          return
        }
        const list = card?.querySelector('.ticket-items:not(.ticket-items-measure)')
        const measureList = card?.querySelector('.ticket-items-measure')
        const more = card?.querySelector('.ticket-more')
        const anchor = card?.querySelector('.request, .ticket-cancel-wrapper, .ticket-action, .ticket-waiting')
        if (!card || !list || !measureList || !more || !anchor) return

        measureList.style.width = `${list.clientWidth}px`
        const listTop = list.getBoundingClientRect().top
        const availableHeight = anchor.getBoundingClientRect().top - listTop - more.getBoundingClientRect().height - 10
        let usedHeight = 0
        let count = 0
        for (const item of measureList.children) {
          const itemHeight = item.getBoundingClientRect().height
          if (usedHeight + itemHeight > availableHeight) break
          usedHeight += itemHeight
          count += 1
        }
        fittedCounts[order.id] = Math.max(1, Math.min(order.items.length, count))
      })

      setVisibleItemCounts((current) => {
        const changed = Object.entries(fittedCounts).some(([id, count]) => current[id] !== count)
        return changed ? { ...current, ...fittedCounts } : current
      })
    }

    fitItemsToCards()
    const observer = new ResizeObserver(fitItemsToCards)
    if (ticketGridRef.current) observer.observe(ticketGridRef.current)
    ticketRefs.current.forEach((card) => observer.observe(card))
    return () => observer.disconnect()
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
    setCancellationOrder(order)
    setCancellationStep('pin')
    setCancellationPin('')
    setCancellationApproval(null)
    setCancellationReason('')
    setPaymentResolution('')
    setInventoryResolution('')
    setCancellationError('')
  }

  function closeCancellation() {
    if (cancellationBusy) return
    setCancellationOrder(null)
    setCancellationApproval(null)
    setCancellationError('')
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
              <col className="kitchen-history-col-status" />
            </colgroup>
            <thead>
              <tr><th>Order</th><th>Customer</th><th>Order Type</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.map((o) => (
                <tr
                  key={o.id}
                  className={`order-row${o.order_type === 'reservation' ? ' reservation-row' : ''}`}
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
                  <td><strong>{o.order_no}</strong></td>
                  <td>{o.customer_name}</td>
                  <td>{o.order_type === 'reservation'
                    ? <span className="reservation-highlight">{ORDER_TYPES[o.order_type]}</span>
                    : (ORDER_TYPES[o.order_type] || o.order_type)}</td>
                  <td>{o.status === 'missed'
                    ? <span className="missed-reservation-badge">Missed Reservation</span>
                    : o.status === 'cancelled'
                      ? <><span className="badge badge-cancelled">Cancelled</span>{' '}<span className="muted">{dateTime(o.cancelled_at)}</span></>
                      : <span className="muted">{dateTime(o.served_at)}</span>}</td>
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
            return (
              <article
                className={`ticket ticket-clickable ${o.special_requests ? 'has-request' : ''} ${o.order_type === 'reservation' ? 'reservation-ticket' : ''} ${expandedOrders[o.id] ? 'ticket-expanded' : ''}`}
                key={o.id}
                ref={(element) => {
                  if (element) ticketRefs.current.set(o.id, element)
                  else ticketRefs.current.delete(o.id)
                }}
                role="link"
                tabIndex={0}
                aria-label={`Open order ${o.order_no}`}
                onClick={(e) => {
                  if (!e.target.closest('button, a')) navigate(`/orders/${o.id}`)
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
                      <strong className="ticket-order-number">{displayOrderNumber(o.order_no)}</strong>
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

                <ul className="ticket-items">
                  {o.items.slice(0, expandedOrders[o.id] ? o.items.length : (visibleItemCounts[o.id] ?? 4)).map((i) => (
                    <li key={i.id}>
                      <span className="ticket-qty">{qty(i.quantity)}×</span>
                      <span>{i.item_name}{i.notes && <div className="note">{i.notes}</div>}</span>
                    </li>
                  ))}
                </ul>
                {o.items.length >= 5 && (expandedOrders[o.id] || (visibleItemCounts[o.id] ?? 4) < o.items.length) && (
                  <button
                    type="button"
                    className="link ticket-more"
                    aria-expanded={!!expandedOrders[o.id]}
                    onClick={() => setExpandedOrders((current) => ({ ...current, [o.id]: !current[o.id] }))}
                  >
                    {expandedOrders[o.id] ? 'See less' : `See more (${o.items.length - (visibleItemCounts[o.id] ?? 4)})`}
                  </button>
                )}

                <ul className="ticket-items ticket-items-measure" aria-hidden="true">
                  {o.items.map((i) => (
                    <li key={i.id}>
                      <span className="ticket-qty">{qty(i.quantity)}</span>
                      <span>{i.item_name}{i.notes && <div className="note">{i.notes}</div>}</span>
                    </li>
                  ))}
                </ul>

                <div className="ticket-bottom">
                  {o.special_requests && (
                    <div className="request ticket-special-request">
                      <Icon name="alert" size={16} />
                      <div className="ticket-request-copy">
                        <strong>SPECIAL REQUEST</strong>
                        <p>{capitalizeFirst(o.special_requests)}</p>
                      </div>
                    </div>
                  )}
                  <div className="ticket-cancel-wrapper">
                    <button
                      type="button"
                      className="btn ticket-cancel-button"
                      disabled={cancellationBusy || updatingOrderId !== null}
                      onClick={() => openCancellation(o)}
                    >
                      Cancel order
                    </button>
                  </div>
                  {status === 'sent' && (
                    <div className="ticket-start-wrapper">
                      <button className="btn ticket-action ticket-start-button" disabled={updatingOrderId !== null} onClick={() => move(o, 'preparing')}>
                        <Icon name="play" size={16} />
                        {updatingOrderId === o.id ? 'Updating...' : 'Start preparing'}
                      </button>
                    </div>
                  )}
                  {status === 'preparing' && (
                    <div className="ticket-standard-action-wrapper">
                      <button className="btn btn-primary wide ticket-action" disabled={updatingOrderId !== null} onClick={() => move(o, 'ready')}>
                        {updatingOrderId === o.id ? 'Updating...' : 'Mark as ready'}
                      </button>
                    </div>
                  )}
                  {status === 'ready' && (
                    <div className="ticket-waiting-wrapper">
                      <p className="muted ticket-waiting">Waiting for service staff to pick it up.</p>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
      {cancellationOrder && (
        <Modal
          title={cancellationStep === 'pin' ? 'Owner authorization' : 'Confirm cancellation'}
          eyebrow={`ORDER ${cancellationOrder.order_no}`}
          showCloseButton
          onClose={closeCancellation}
        >
          <form className="form" onSubmit={cancellationStep === 'pin' ? verifyCancelPin : confirmCancellation}>
            <ErrorBox message={cancellationError} />
            {cancellationStep === 'pin' ? (
              <>
                <p>Enter an active owner&apos;s PIN to request cancellation approval.</p>
                <label>Owner PIN
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,12}"
                    maxLength={12}
                    value={cancellationPin}
                    onChange={(event) => setCancellationPin(event.target.value)}
                    autoComplete="off"
                    autoFocus
                    required
                  />
                </label>
                <div className="form-actions">
                  <button className="btn btn-primary" disabled={cancellationBusy}>
                    {cancellationBusy ? 'Verifying...' : 'Verify PIN'}
                  </button>
                  <button type="button" className="btn" disabled={cancellationBusy} onClick={closeCancellation}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <p>The owner PIN was verified. Are you sure you want to cancel order {cancellationOrder.order_no}?</p>
                <label>Reason for cancellation
                  <textarea
                    value={cancellationReason}
                    onChange={(event) => setCancellationReason(event.target.value)}
                    maxLength={500}
                    required
                  />
                </label>
                {cancellationApproval.payment_resolution_required && (
                  <label>Payment outcome
                    <select value={paymentResolution} onChange={(event) => setPaymentResolution(event.target.value)} required>
                      <option value="">Choose an outcome</option>
                      <option value="refunded">Customer was refunded</option>
                      <option value="not_refunded">Customer was not refunded</option>
                    </select>
                  </label>
                )}
                {cancellationApproval.inventory_resolution_required && (
                  <label>Ingredients used for this order
                    <select value={inventoryResolution} onChange={(event) => setInventoryResolution(event.target.value)} required>
                      <option value="">Choose an outcome</option>
                      <option value="consumed">Consumed or wasted — keep stock deducted</option>
                      <option value="restocked">Fully restocked — add ingredients back to inventory</option>
                    </select>
                  </label>
                )}
                {cancellationApproval.inventory_resolution_required && (
                  <p className="muted">Choose “Fully restocked” only if all deducted ingredients were safely returned to inventory.</p>
                )}
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={cancellationBusy}
                    onClick={() => {
                      setCancellationStep('pin')
                      setCancellationApproval(null)
                      setCancellationError('')
                    }}
                  >
                    Back
                  </button>
                  <button className="btn btn-danger" disabled={cancellationBusy}>
                    {cancellationBusy ? 'Cancelling...' : 'Confirm cancellation'}
                  </button>
                </div>
              </>
            )}
          </form>
        </Modal>
      )}
    </>
  )
}