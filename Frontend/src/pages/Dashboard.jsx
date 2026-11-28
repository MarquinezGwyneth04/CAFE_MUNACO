import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import { useFetch } from '../hooks.js'
import {
  Empty,
  ErrorBox,
  Loading,
  PageHeader,
  StatCard,
  StatusBadge,
} from '../components/ui.jsx'
import {
  ORDER_TYPES,
  dateTime,
  peso,
  qty,
  timeAgo,
} from '../utils.js'
import KitchenDashboard from '../modules/kitchen/KitchenDashboard.jsx'

const greeting = () => {
  const h = new Date().getHours()
  return h < 12
    ? 'Good morning'
    : h < 18
      ? 'Good afternoon'
      : 'Good evening'
}

// Shared role-specific dashboard entry point.
// [WBS 1] Display the cashier dashboard.
// [WBS 2.1.1 - 2.3.1] Display the kitchen dashboard and its summary.
export default function Dashboard() {
  const { user } = useAuth()

  const { data, error, loading } = useFetch('/dashboard', {
    poll: 15000,
  })

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user.full_name.split(' ')[0]}`}
        subtitle={new Date().toLocaleDateString('en-PH', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })}
      />

      <ErrorBox message={error} />

      {loading && !data ? (
        <Loading />
      ) : data ? (
        user.role === 'kitchen' ? (
          <KitchenDashboard data={data} />
        ) : (
          <Body role={user.role} d={data} />
        )
      ) : null}
    </>
  )
}

function Body({ role, d }) {
  const navigate = useNavigate()
  const s = d.stats

  const orderRowProps = (id, orderNo) => ({
    className: 'order-row',
    role: 'link',
    tabIndex: 0,
    'aria-label': `Open order ${orderNo}`,
    onClick: (e) => {
      if (!e.target.closest('a, button')) {
        navigate(`/orders/${id}`)
      }
    },
    onKeyDown: (e) => {
      if (
        e.target === e.currentTarget &&
        (e.key === 'Enter' || e.key === ' ')
      ) {
        e.preventDefault()
        navigate(`/orders/${id}`)
      }
    },
  })

  // [WBS 1] Display the cashier dashboard summary.
  if (role === 'cashier') {
    return (
      <>
        <div className="stats">
          <StatCard label="Orders today" value={s.today_orders} />
          <StatCard label="Not sent yet" value={s.drafts} />
          <StatCard label="In the kitchen" value={s.in_kitchen} />
          <StatCard
            label="Ready to serve"
            value={s.ready}
            tone={s.ready ? 'good' : ''}
          />
        </div>

        <div className="grid-2">
          <section className="panel">
            <h2>Ready to serve</h2>

            {d.ready_orders.length === 0 ? (
              <Empty>Nothing is ready yet.</Empty>
            ) : (
              <ul className="rows">
                {d.ready_orders.map((o) => (
                  <li
                    key={o.id}
                    {...orderRowProps(o.id, o.order_no)}
                  >
                    <Link to={`/orders/${o.id}`}>
                      <strong>{o.order_no}</strong> {o.customer_name}
                    </Link>

                    <span className="muted">
                      {o.table_no || ORDER_TYPES[o.order_type]}
                      {' · '}ready {timeAgo(o.ready_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Latest orders</h2>

            {d.recent_orders.length === 0 ? (
              <Empty>No orders yet.</Empty>
            ) : (
              <ul className="rows">
                {d.recent_orders.map((o) => (
                  <li
                    key={o.id}
                    {...orderRowProps(o.id, o.order_no)}
                  >
                    <Link to={`/orders/${o.id}`}>
                      <strong>{o.order_no}</strong> {o.customer_name}
                    </Link>

                    <span>
                      <StatusBadge status={o.status} />
                      {' '}
                      <span className="muted">
                        {peso(o.total)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </>
    )
  }

  return null
}
