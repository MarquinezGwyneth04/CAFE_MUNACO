// [WBS 1.3.1] Display the cashier dashboard summary.
if (role === 'cashier')
  return (
    <>
      <div className="stats">
        <StatCard label="Orders today" value={s.today_orders} />
        <StatCard label="Not sent yet" value={s.drafts} />
        <StatCard label="In the kitchen" value={s.in_kitchen} />
        <StatCard label="Ready to serve" value={s.ready} tone={s.ready ? 'good' : ''} />
      </div>
      <div className="grid-2">
        <section className="panel">
          <h2>Ready to serve</h2>
          {d.ready_orders.length === 0 ? <Empty>Nothing is ready yet.</Empty> : (
            <ul className="rows">
              {d.ready_orders.map((o) => (
                <li key={o.id} {...orderRowProps(o.id, o.order_no)}>
                  <Link to={`/orders/${o.id}`}><strong>{o.order_no}</strong> {o.customer_name}</Link>
                  <span className="muted">{o.table_no || ORDER_TYPES[o.order_type]} · ready {timeAgo(o.ready_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <h2>Latest orders</h2>
          <ul className="rows">
            {d.recent_orders.map((o) => (
              <li key={o.id} {...orderRowProps(o.id, o.order_no)}>
                <Link to={`/orders/${o.id}`}><strong>{o.order_no}</strong> {o.customer_name}</Link>
                <span><StatusBadge status={o.status} /> <span className="muted">{peso(o.total)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )