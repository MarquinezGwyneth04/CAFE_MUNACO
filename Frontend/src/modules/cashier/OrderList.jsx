

import { Empty, ErrorBox, Loading, PageHeader, StatusBadge } from '../../components/ui.jsx'
import { ORDER_TYPES, STATUS_LABEL, dateTime, peso, qty } from '../../utils.js'

// [WBS 1.2.1] DISPLAY ORDER LIST AND ORDER DETAILS


function OrderListDisplay({ data, user, navigate }) {
  return (
    <>
      {data?.length === 0 ? (
        <Empty>
          No orders found. {user.role === 'cashier' && 'Create one with “New order”.'}
        </Empty>
      ) : (
        <div className="table-wrap orders-table-wrap">
          <table className="orders-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Items</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>

            <tbody>
              {data?.map((o) => (
                <tr
                  key={o.id}
                  className="order-row"
                  tabIndex={0}
                  aria-label={`View order ${o.order_no}`}
                  onClick={() => navigate(`/orders/${o.id}`)}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === 'Enter' || e.key === ' ')
                    ) {
                      e.preventDefault()
                      navigate(`/orders/${o.id}`)
                    }
                  }}
                >
                  <td data-label="Order">
                    <strong>{o.order_no}</strong>
                  </td>

                  <td data-label="Customer">{o.customer_name}</td>

                  <td data-label="Items">{qty(o.item_count)}</td>

                  <td className="num" data-label="Total">
                    {peso(o.total)}
                  </td>

                  <td data-label="Status">
                    <StatusBadge status={o.status} />
                  </td>

                  <td className="muted" data-label="Created">
                    {dateTime(o.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
