import { useState } from 'react'
import { Empty, ErrorBox, Loading, PageHeader, StatCard } from '../../components/ui.jsx'
import { useFetch } from '../../hooks.js'
import { qs } from '../../services/api.js'
import { peso, qty } from '../../utils.js'

export default function Reports() {
  const [days, setDays] = useState('30')
  const { data, error, loading } = useFetch(`/reports/summary${qs({ days })}`)

  return (
    <>
      <PageHeader title="Sales Analytics" subtitle="Served orders only">
        <select value={days} onChange={(event) => setDays(event.target.value)} aria-label="Analytics period">
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="365">Last 365 days</option>
        </select>
      </PageHeader>

      <ErrorBox message={error} />
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="stats">
            <StatCard label="Sales" value={peso(data.totals.sales)} />
            <StatCard label="Served orders" value={qty(data.totals.orders)} />
            <StatCard label="Items sold" value={qty(data.totals.items_sold)} />
            <StatCard label="Sales today" value={peso(data.overview.sales_today)} />
            <StatCard label="Total revenue" value={peso(data.overview.total_revenue)} />
          </div>

          <div className="grid-2">
            <section className="panel">
              <h2>Top items</h2>
              {data.top_items.length === 0 ? <Empty>No served items for this period.</Empty> : (
                <ul className="rows">
                  {data.top_items.map((item) => (
                    <li key={item.item_name}>
                      <strong>{item.item_name}</strong>
                      <span className="muted">{qty(item.quantity)} sold · {peso(item.sales)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel">
              <h2>Sales by category</h2>
              {data.by_category.length === 0 ? <Empty>No category sales for this period.</Empty> : (
                <ul className="rows">
                  {data.by_category.map((item) => (
                    <li key={item.category}>
                      <strong>{item.category}</strong>
                      <span className="muted">{qty(item.quantity)} sold · {peso(item.sales)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="panel" style={{ marginTop: '16px' }}>
            <h2>Daily sales</h2>
            {data.daily.length === 0 ? <Empty>No sales for this period.</Empty> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Orders</th><th className="num">Sales</th></tr></thead>
                  <tbody>
                    {data.daily.map((row) => (
                      <tr key={row.day}>
                        <td>{row.day}</td>
                        <td>{qty(row.orders)}</td>
                        <td className="num">{peso(row.sales)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  )
}
