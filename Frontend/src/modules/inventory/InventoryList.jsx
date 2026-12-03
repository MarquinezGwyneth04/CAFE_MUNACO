import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useFetch } from '../../hooks.js'
import { api, qs } from '../../services/api.js'
import { Empty, ErrorBox, Loading, Modal, PageHeader, StatCard, StockBadge } from '../../components/ui.jsx'
import { INVENTORY_CATEGORIES, dateTime, qty } from '../../utils.js'
import Icon from '../../components/Icon.jsx'
import ActionMenu from '../../components/ActionMenu.jsx'
import ItemForm from './ItemForm.jsx'

// "Inventory List" for inventory staff, "Inventory Overview" (readOnly) for the owner
// [WBS 3.1.1] Implement inventory item create, update, and delete.
// [WBS 3.3.1] Display low-stock items and inventory dashboard.
// [WBS 4.3.2] Owner inventory overview reuses this list in read-only mode.
export default function InventoryList({ readOnly, embedded = false }) {
  const [params] = useSearchParams()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [inventoryFilter, setInventoryFilter] = useState(() => params.get('low') === '1' ? 'low' : '')
  const [overviewFilter, setOverviewFilter] = useState(() => params.get('low') === '1' ? 'low' : '')
  const [showAddItem, setShowAddItem] = useState(false)
  const [confirmItem, setConfirmItem] = useState(null)
  const [actionError, setActionError] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const inventoryFilterRef = useRef(null)
  const { data, error, loading, reload } = useFetch(`/inventory${qs({
    q,
    category,
    fresh: readOnly ? (overviewFilter === 'fresh' ? '1' : '') : (inventoryFilter === 'fresh' ? '1' : ''),
    low: readOnly ? (overviewFilter === 'low' ? '1' : '') : (inventoryFilter === 'low' ? '1' : ''),
  })}`, { poll: 30000 })

  const lowCount = data?.filter((i) => i.stock_status !== 'ok').length ?? 0
  const ownerEmbedded = embedded && readOnly

  useEffect(() => {
    function closeFilterOnOutsidePointer(event) {
      if (!inventoryFilterRef.current?.contains(event.target)) {
        inventoryFilterRef.current?.removeAttribute('open')
      }
    }

    document.addEventListener('pointerdown', closeFilterOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeFilterOnOutsidePointer)
  }, [])

  function closeDeleteConfirmation() {
    if (deletingId) return
    setConfirmItem(null)
    setActionError('')
  }

  async function removeItem() {
    if (!confirmItem) return
    const item = confirmItem
    setActionError('')
    setDeletingId(item.id)
    try {
      await api(`/inventory/${item.id}`, { method: 'DELETE' })
      setConfirmItem(null)
      reload()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  function renderTable(items) {
    return (
      <div className={`table-wrap inventory-table-wrap${ownerEmbedded ? ' orders-table-wrap' : ''}`}>
        <table className={`inventory-table${readOnly ? ' read-only' : ''}`}>
          <thead>
            <tr><th>Item</th><th>Fresh</th><th>Category</th><th className="num">On hand</th><th className="num">Reorder at</th><th>Status</th><th>Updated</th>{!readOnly && <th className="inventory-actions-heading">Actions</th>}</tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td data-label="Item">
                  <div className="inventory-item-cell">
                    <strong className="inventory-item-name">{i.name}</strong>
                    {Boolean(i.is_fresh) && <span className="tag inventory-fresh-mobile">Fresh</span>}
                  </div>
                </td>
                <td data-label="Fresh">{i.is_fresh ? <span className="tag">Fresh</span> : <span className="muted">—</span>}</td>
                <td data-label="Category"><span className="inventory-category">{i.category}</span></td>
                <td className="num" data-label="On hand">
                  <span className="inventory-quantity"><span className="inventory-quantity-value">{qty(i.quantity)}</span><span className="inventory-quantity-unit">{i.unit}</span></span>
                </td>
                <td className="num" data-label="Reorder at">
                  <span className="inventory-quantity"><span className="inventory-quantity-value">{qty(i.reorder_level)}</span><span className="inventory-quantity-unit">{i.unit}</span></span>
                </td>
                <td data-label="Status"><StockBadge status={i.stock_status} /></td>
                <td className="inventory-updated" data-label="Updated">{dateTime(i.updated_at)}</td>
                {!readOnly && (
                  <td className="inventory-actions-cell" data-label="Actions">
                    <div className="inventory-row-actions">
                      <ActionMenu
                        label={`More actions for ${i.name}`}
                        title="More actions"
                        className="inventory-more"
                        triggerClassName="icon-button"
                        menuClassName="inventory-action-menu"
                        trigger={<Icon name="moreVertical" size={19} />}
                        portal
                      >
                          <Link className="inventory-action-option" to={`/stock-management?tab=in&item=${i.id}`}>
                            <Icon name="download" size={16} /> Stock In
                          </Link>
                          <Link className="inventory-action-option" to={`/stock-management?tab=out&item=${i.id}`}>
                            <Icon name="upload" size={16} /> Stock Out
                          </Link>
                          <Link className="inventory-action-option" to={`/inventory/${i.id}/edit`}>
                            <Icon name="edit" size={16} /> Edit
                          </Link>
                          <button
                            type="button"
                            className="inventory-action-option danger"
                            disabled={deletingId === i.id}
                            onClick={() => {
                              setActionError('')
                              setConfirmItem(i)
                            }}
                          >
                            <Icon name="trash" size={16} />
                            Delete
                          </button>
                      </ActionMenu>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <>
      {!embedded && (
        <PageHeader
          title={readOnly ? 'Inventory Overview' : 'Inventory Management'}
          subtitle={readOnly ? 'Current quantities and availability. View only.' : undefined}
        >
          {!readOnly && <button className="btn btn-primary" onClick={() => setShowAddItem(true)}>Add new item</button>}
        </PageHeader>
      )}

      <div className="stats">
        <StatCard label="Total Item" value={data?.length ?? '–'} />
        {ownerEmbedded ? (
          <section className="stat owner-stock-status" aria-label="Inventory stock status">
            <div className="owner-stock-status-item is-low">
              <strong className="stat-value">{data ? qty(data.filter((item) => item.stock_status === 'low').length) : '–'}</strong>
              <span className="stat-label">Low stock</span>
            </div>
            <div className="owner-stock-status-item is-out">
              <strong className="stat-value">{data ? qty(data.filter((item) => item.stock_status === 'out').length) : '–'}</strong>
              <span className="stat-label">Out of stock</span>
            </div>
          </section>
        ) : (
          <StatCard label="Low or out of stock" value={lowCount} tone={lowCount ? 'warn' : ''} />
        )}
        <StatCard label="Fresh products shown" value={data?.filter((i) => Number(i.is_fresh) === 1).length ?? '–'} />
      </div>

      <div className={ownerEmbedded ? 'orders-list-panel inventory-owner-panel' : undefined}>
        <div className={`filters${ownerEmbedded ? ' orders-page-filters inventory-owner-filters' : ''}`}>
          {ownerEmbedded ? (
            <label className="orders-search-field">
              <Icon name="search" size={19} />
              <input
                className="search"
                placeholder="Search items"
                aria-label="Search items"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          ) : (
            <input className="search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
          )}
          <div className={ownerEmbedded ? 'orders-select-wrap' : undefined}>
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {INVENTORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          {readOnly ? (
            <div className={ownerEmbedded ? 'orders-select-wrap' : undefined}>
              <select value={overviewFilter} onChange={(e) => setOverviewFilter(e.target.value)} aria-label="Inventory filter">
                <option value="">All items</option>
                <option value="fresh">Fresh products only</option>
                <option value="low">Low stock only</option>
              </select>
            </div>
          ) : (
            <details className="inventory-filter-dropdown" ref={inventoryFilterRef}>
              <summary>
                Filters
              </summary>
              <div className="inventory-filter-menu">
                <label className="inventory-filter-option">
                  <input
                    type="checkbox"
                    checked={inventoryFilter === 'fresh'}
                    onChange={(e) => setInventoryFilter(e.target.checked ? 'fresh' : '')}
                  />
                  Fresh products
                </label>
                <label className="inventory-filter-option">
                  <input
                    type="checkbox"
                    checked={inventoryFilter === 'low'}
                    onChange={(e) => setInventoryFilter(e.target.checked ? 'low' : '')}
                  />
                  Low stock
                </label>
              </div>
            </details>
          )}
        </div>

        <ErrorBox message={error} />
        {loading && !data ? <Loading /> : data?.length === 0 ? <Empty>No items match these filters.</Empty> : renderTable(data ?? [])}
      </div>
      {showAddItem && (
        <ItemForm
          modal
          onClose={() => setShowAddItem(false)}
          onSaved={() => {
            setShowAddItem(false)
            reload()
          }}
        />
      )}
      {confirmItem && (
        <Modal
          title="Delete inventory item?"
          eyebrow="Confirm deletion"
          className="inventory-delete-modal"
          showCloseButton
          onClose={closeDeleteConfirmation}
        >
          <ErrorBox message={actionError} />
          <div className="inventory-delete-item">
            <span className="inventory-delete-icon"><Icon name="trash" size={20} /></span>
            <div className="inventory-delete-item-copy">
              <strong>{confirmItem.name}</strong>
              <span>{confirmItem.category} · {qty(confirmItem.quantity)} {confirmItem.unit} on hand</span>
            </div>
          </div>
          <p className="inventory-delete-warning">
            This action cannot be undone. Items used in menu recipes, order history, or stock history cannot be deleted.
          </p>
          <div className="inventory-delete-actions">
            <button type="button" className="btn" disabled={Boolean(deletingId)} onClick={closeDeleteConfirmation}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={Boolean(deletingId)}
              onClick={removeItem}
            >
              {deletingId ? 'Deleting...' : 'Delete item'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}