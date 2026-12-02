import { useSearchParams } from 'react-router-dom'
import { ErrorBox } from '../../components/ui.jsx'
import { useFetch } from '../../hooks.js'
import KitchenQueue from './KitchenQueue.jsx'
import './KitchenOrders.css'

const ORDER_STAGES = [
  { status: 'sent', label: 'Incoming', countKey: 'incoming' },
  { status: 'preparing', label: 'Preparing', countKey: 'preparing' },
  { status: 'ready', label: 'Ready', countKey: 'ready' },
]

// [WBS 2.1.1] Display incoming, preparing, and ready orders.
export default function KitchenOrders() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { data: dashboard, error: countsError } = useFetch('/dashboard', { poll: 10000 })
  const requestedStatus = searchParams.get('status')
  const activeStatus = ORDER_STAGES.some((stage) => stage.status === requestedStatus) ? requestedStatus : 'sent'

  const toolbar = (
    <>
      <ErrorBox message={countsError} />
      <div className="stock-tabs kitchen-status-tabs" role="tablist" aria-label="Filter orders by status">
        {ORDER_STAGES.map((stage) => {
          const count = dashboard?.stats?.[stage.countKey]
          return (
            <button
              key={stage.status}
              type="button"
              role="tab"
              className={activeStatus === stage.status ? 'active' : ''}
              aria-selected={activeStatus === stage.status}
              aria-label={count === undefined ? undefined : `${stage.label}, ${count} orders`}
              onClick={() => setSearchParams({ status: stage.status })}
            >
              {stage.label}
              {count !== undefined && <span className="kitchen-status-count" aria-hidden="true">{count}</span>}
            </button>
          )
        })}
      </div>
    </>
  )

  const emptyMessages = {
    sent: 'No new orders. They appear here as soon as the cashier sends them.',
    preparing: 'Nothing is being prepared right now.',
    ready: 'No orders are waiting for service.',
  }

  return (
    <div className="kitchen-orders-page">
      <KitchenQueue status={activeStatus} title="Orders" empty={emptyMessages[activeStatus]} toolbar={toolbar} />
    </div>
  )
}
