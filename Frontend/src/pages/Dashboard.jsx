import { httpError, isBlank } from '../utils/http.js';
import { findMenuItemsByIds } from '../models/orderModel.js';
import { assertMenuOrderStock } from './orderInventoryService.js';
import { pool } from '../config/db.js';

export const ORDER_STATUSES = ['pending', 'sent', 'preparing', 'ready', 'served', 'cancelled'];
export const ORDER_TYPES = ['dine_in', 'takeout', 'reservation', 'buffet', 'birthday', 'special_event', 'advance_order'];
export const KITCHEN_VISIBLE_STATUSES = ['sent', 'preparing', 'ready', 'served'];

const NEEDS_SCHEDULE = ['reservation', 'buffet', 'birthday', 'special_event', 'advance_order'];

const TRANSITIONS = {
  kitchen: { sent: 'preparing', preparing: 'ready' },
  cashier: { ready: 'served' },
};

export function isKitchenVisibleStatus(status) {
  return KITCHEN_VISIBLE_STATUSES.includes(status);
}

// [WBS 1.2.2] Enforce cashier serving and cancellation transitions.
// [WBS 2.1.2] Enforce kitchen preparation transitions.
export function getAllowedOrderTransition(role, currentStatus) {
  return TRANSITIONS[role]?.[currentStatus];
}

// Kitchen staff must never see prices or totals.
// [WBS 2.1.1] Hide prices and payment fields from kitchen users.
export function stripOrderPrices(order, role) {
  if (role !== 'kitchen') return order;
  const { total, payment_status, payment_method, paid_at, ...rest } = order;
  if (rest.items) rest.items = rest.items.map(({ unit_price, ...item }) => item);
  return rest;
}

// Reads the form, checks it, and rebuilds item lines using the real menu prices.
// [WBS 1.1.1] Validate order fields, menu prices, availability, and scheduled times.
export async function validateOrder(body, preservedUnavailable = new Map(), db = pool) {
  const customer_name = String(body.customer_name || '').trim();
  if (!customer_name) throw httpError(400, 'Enter the customer name.');

  const order_type = body.order_type;
  if (!ORDER_TYPES.includes(order_type)) throw httpError(400, 'Choose an order type.');

  let scheduled_at = null;
  if (NEEDS_SCHEDULE.includes(order_type)) {
    if (isBlank(body.scheduled_at)) throw httpError(400, 'Set the date and time for this reservation, event or advance order.');
    const raw = String(body.scheduled_at);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw);
    if (!match) throw httpError(400, 'Enter a valid scheduled date and time.');
    const [y, mo, d, h, mi] = match.slice(1).map(Number);
    const scheduledDate = new Date(y, mo - 1, d, h, mi);
    if (scheduledDate.getFullYear() !== y || scheduledDate.getMonth() !== mo - 1 || scheduledDate.getDate() !== d || scheduledDate.getHours() !== h || scheduledDate.getMinutes() !== mi) {
      throw httpError(400, 'Enter a valid scheduled date and time.');
    }
    if (scheduledDate <= new Date()) throw httpError(400, 'Scheduled date and time must be in the future.');
    scheduled_at = raw.replace('T', ' ');
  }

  const guests = isBlank(body.guests) ? null : Number(body.guests);
  if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 500)) {
    throw httpError(400, 'Number of guests must be a whole number from 1 to 500.');
  }

  const lines = Array.isArray(body.items) ? body.items : [];
  if (!lines.length) throw httpError(400, 'Add at least one item to the order.');

  const ids = lines.map((l) => Number(l.menu_item_id));
  const menu = await findMenuItemsByIds(ids, db);
  const menuById = new Map(menu.map((m) => [m.id, m]));

  const items = lines.map((l) => {
    const m = menuById.get(Number(l.menu_item_id));
    const quantity = Number(l.quantity);
    const notes = isBlank(l.notes) ? null : String(l.notes).trim().slice(0, 255);
    if (!m) {
      const preserved = preservedUnavailable.get(row:${Number(l.existing_item_id)});
      if (!preserved || preserved.menu_item_id !== null || preserved.quantity !== quantity || (preserved.notes || null) !== notes) {
        throw httpError(400, 'One of the items is not on the menu. Remove it or replace it before saving.');
      }
      return preserved;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      throw httpError(400, Quantity for ${m.name} must be a whole number from 1 to 999.);
    }
    if (!m.is_available) {
      const preserved = preservedUnavailable.get(m.id);
      if (!preserved || preserved.quantity !== quantity || (preserved.notes || null) !== notes) {
        throw httpError(400, ${m.name} is no longer available. Remove it or replace it before saving.);
      }
      return { ...preserved, menu_item_id: m.id };
    }
    if (!m.has_recipe) {
      throw httpError(409, ${m.name} has no inventory recipe yet. Ask an owner to finish its recipe before ordering.);
    }
    return {
      menu_item_id: m.id,
      item_name: m.name,
      quantity,
      unit_price: m.price,
      notes,
    };
  });
  await assertMenuOrderStock(items, db);

  return {
    header: {
      customer_name,
      order_type,
      table_no: isBlank(body.table_no) ? null : String(body.table_no).trim().slice(0, 30),
      guests,
      scheduled_at,
      special_requests: isBlank(body.special_requests) ? null : String(body.special_requests).trim(),
    },
    items,
    total: items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0),
  };
}
Zenin Mae
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import { useFetch } from '../hooks.js'
import { Empty, ErrorBox, Loading, PageHeader, StatCard, StatusBadge } from '../components/ui.jsx'
import { ORDER_TYPES, STATUS_LABEL, dateTime, peso, qty, timeAgo } from '../utils.js'
import KitchenDashboard from '../modules/kitchen/KitchenDashboard.jsx'
import Reports from '../modules/owner/Reports.jsx'

const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

// Shared role-specific dashboard entry point.
// [WBS 1.3.1] Display cashier dashboard summary.
// [WBS 2.3.1] Display kitchen dashboard summary.
// [WBS 3.3.1] Display low-stock items and inventory dashboard.
// [WBS 4.1.1] Display owner overview dashboard.
export default function Dashboard() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const ownerTab = searchParams.get('tab') === 'analytics' ? 'analytics' : 'overview'
  const { data, error, loading } = useFetch('/dashboard', {
    poll: user.role === 'owner' && ownerTab === 'analytics' ? undefined : 15000,
  })

  function selectOwnerTab(tab) {
    const next = new URLSearchParams(searchParams)
    if (tab === 'overview') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next)
  }

  return (
    <>
      <PageHeader title={user.role === 'owner' ? 'Overview' : `${greeting()}, ${user.full_name.split(' ')[0]}`} subtitle={new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} />
      {user.role === 'owner' ? (
        <>
          <div className="stock-tabs owner-overview-tabs" role="tablist" aria-label="Owner overview">
            <button
              id="owner-overview-tab"
              type="button"
              role="tab"
              aria-selected={ownerTab === 'overview'}
              aria-controls="owner-overview-panel"
              className={ownerTab === 'overview' ? 'active' : ''}
              onClick={() => selectOwnerTab('overview')}
            >
              Overview
            </button>
            <button
              id="owner-analytics-tab"
              type="button"
              role="tab"
              aria-selected={ownerTab === 'analytics'}
              aria-controls="owner-analytics-panel"
              className={ownerTab === 'analytics' ? 'active' : ''}
              onClick={() => selectOwnerTab('analytics')}
            >
              Analytics
            </button>
          </div>
          <section id="owner-overview-panel" role="tabpanel" aria-labelledby="owner-overview-tab" hidden={ownerTab !== 'overview'}>
            <ErrorBox message={error} />
            {loading && !data ? <Loading /> : data && <Body role={user.role} d={data} />}
          </section>
          <section id="owner-analytics-panel" role="tabpanel" aria-labelledby="owner-analytics-tab" hidden={ownerTab !== 'analytics'}>
            {ownerTab === 'analytics' && <Reports />}
          </section>
        </>
      ) : (
        <>
          <ErrorBox message={error} />
          {loading && !data ? <Loading /> : data && (
            user.role === 'kitchen' ? <KitchenDashboard data={data} /> : <Body role={user.role} d={data} />
          )}
        </>
      )}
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
    'aria-label': Open order ${orderNo},
    onClick: (e) => {
      if (!e.target.closest('a, button')) navigate(/orders/${id})
    },
    onKeyDown: (e) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        navigate(/orders/${id})
      }
    },
  })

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

  // [WBS 3.3.1] Display the inventory dashboard summary and low-stock items.
  if (role === 'inventory')
    return (
      <>
        <div className="stats">
          <StatCard label="Items tracked" value={s.total_items} />
          <StatCard label="Running low" value={s.low_stock} tone={s.low_stock ? 'warn' : ''} />
          <StatCard label="Out of stock" value={s.out_of_stock} tone={s.out_of_stock ? 'bad' : ''} />
          <StatCard label="Stock updates today" value={s.movements_today} />
        </div>
        <div className="grid-2">
          <section className="panel">
            <h2>Needs restocking</h2>
            {d.low_items.length === 0 ? <Empty>Everything is above its reorder level.</Empty> : (
              <ul className="rows">
                {d.low_items.map((i) => (
                  <li key={i.id}>
                    <strong>{i.name}</strong>
                    <span className="muted">{qty(i.quantity)} / {qty(i.reorder_level)} {i.unit}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link className="link" to="/inventory?low=1">See all low stock</Link>
          </section>
          <section className="panel">
            <h2>Recent stock changes</h2>
            <ul className="rows">
              {d.recent_movements.map((m) => (
                <li key={m.id}>
                  <span><span className={`badge move-${m.movement_type}`}>{m.movement_type === 'in' ? 'In' : 'Out'}</span> {m.item_name}</span>
                  <span className="muted">{qty(m.quantity)} {m.unit} · {dateTime(m.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </>
    )

  // [WBS 4.1.1] Display the owner overview dashboard.
  return (
    <>
      <div className="stats">
        <StatCard label="Sales today (served)" value={peso(s.today_sales)} />
        <StatCard label="Orders today" value={s.today_orders} />
        <StatCard label="Orders in progress" value={s.active_orders} />
        <StatCard label="Items low or out" value={s.low_stock} tone={s.low_stock ? 'warn' : ''} />
        <StatCard label="Active staff accounts" value={s.active_staff} />
      </div>
      <div className="grid-2">
        <section className="panel">
          <h2>What staff just did</h2>
          {d.activity.length === 0 ? <Empty>No activity yet.</Empty> : (
            <ul className="rows">
              {d.activity.map((a) => (
                <li key={a.id}>
                  <span><strong>{a.full_name}</strong> <span className="muted">{a.details}</span></span>
                  <span className="muted">{timeAgo(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="stack">
          <section className="panel">
            <h2>Today’s orders by status</h2>
            {d.order_status.length === 0 ? <Empty>No orders yet today.</Empty> : (
              <ul className="rows">
                {d.order_status.map((r) => (
                  <li key={r.status}><span>{STATUS_LABEL[r.status]}</span><strong>{qty(r.count)}</strong></li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel">
            <h2>Low stock</h2>
            {d.low_items.length === 0 ? <Empty>All items are above their reorder level.</Empty> : (
              <ul className="rows">
                {d.low_items.map((i) => (
                  <li key={i.id}><strong>{i.name}</strong><span className="muted">{qty(i.quantity)} / {qty(i.reorder_level)} {i.unit}</span></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  )
}