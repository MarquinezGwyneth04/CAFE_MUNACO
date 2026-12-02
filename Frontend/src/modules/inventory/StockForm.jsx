import { useEffect, useId, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useFetch } from '../../hooks.js'
import { ErrorBox, Loading, PageHeader } from '../../components/ui.jsx'
import { qty } from '../../utils.js'

const OUT_REASONS = [
  'Used in kitchen',
  'Spoiled',
  'Wasted',
  'Returned to supplier',
  'Event or advance order',
  'Other',
]

// [WBS 3.2.1] Record stock-in and stock-out transactions.
export default function StockForm({ type, embedded = false, onStockChanged }) {
  const [params] = useSearchParams()
  const { data: items, error: loadError, reload } = useFetch('/inventory')
  const [itemSearch, setItemSearch] = useState('')
  const [itemPickerOpen, setItemPickerOpen] = useState(false)
  const [activeItemIndex, setActiveItemIndex] = useState(-1)
  const itemPickerRef = useRef(null)
  const itemSearchRef = useRef(null)
  const itemOptionsId = useId()
  const [form, setForm] = useState({
    item: params.get('item') || '',
    quantity: '',
    supplier: '',
    reason: type === 'out' ? OUT_REASONS[0] : 'Delivery',
    note: '',
  })
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (field) => (event) => {
    setForm((previous) => ({ ...previous, [field]: event.target.value }))
  }

  const selected = items?.find((item) => String(item.id) === String(form.item))
  const searchTerm = itemSearch.trim().toLowerCase()
  const filteredItems = (items || []).filter((item) => item.name.toLowerCase().includes(searchTerm))
  const activeItem = filteredItems[activeItemIndex]

  useEffect(() => {
    if (!itemPickerOpen) return undefined

    function closeOnOutsideClick(event) {
      if (!itemPickerRef.current?.contains(event.target)) setItemPickerOpen(false)
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [itemPickerOpen])

  function chooseItem(item) {
    setForm((previous) => ({ ...previous, item: String(item.id) }))
    setItemSearch('')
    setActiveItemIndex(-1)
    setItemPickerOpen(false)
  }

  function handleItemKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setItemPickerOpen(true)
      setActiveItemIndex((index) => Math.min(index + 1, filteredItems.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setItemPickerOpen(true)
      setActiveItemIndex((index) => index < 0 ? filteredItems.length - 1 : Math.max(index - 1, 0))
    } else if (event.key === 'Enter' && itemPickerOpen && filteredItems.length > 0) {
      event.preventDefault()
      chooseItem(activeItem || filteredItems[0])
    } else if (event.key === 'Escape' && itemPickerOpen) {
      event.preventDefault()
      setItemPickerOpen(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    setDone('')

    const quantity = Number(form.quantity)
    if (!form.item) {
      setError('Choose an item first.')
      return
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('Enter a quantity greater than zero.')
      return
    }
    if (type === 'out' && selected && quantity > Number(selected.quantity)) {
      setError(`Only ${qty(selected.quantity)} ${selected.unit} available.`)
      return
    }

    setBusy(true)
    try {
      const result = await api(`/inventory/${form.item}/stock-${type}`, {
        method: 'POST',
        body: form,
      })
      setDone(
        `${type === 'in' ? 'Received' : 'Removed'} ${qty(form.quantity)} ${result.item.unit} of ${result.item.name}. Now ${qty(result.item.quantity)} ${result.item.unit} on hand.`,
      )
      setForm((previous) => ({ ...previous, quantity: '', supplier: '', note: '' }))
      reload()
      onStockChanged?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (!items && !loadError) return <Loading />

  return (
    <>
      {!embedded && (
        <PageHeader
          title={type === 'in' ? 'Stock In' : 'Stock Out'}
          subtitle={type === 'in'
            ? 'Record supplies you purchased or received.'
            : 'Record supplies that were used or removed.'}
        />
      )}

      <form className="panel form narrow" onSubmit={submit}>
        <ErrorBox message={error || loadError} />
        {done && <div className="alert alert-ok" role="status">{done}</div>}

        <label>
          Item
          <div
            className="stock-item-picker"
            ref={itemPickerRef}
            onBlur={(event) => {
              if (!itemPickerRef.current?.contains(event.relatedTarget)) setItemPickerOpen(false)
            }}
          >
            <div className="stock-item-picker-control">
              <input
                ref={itemSearchRef}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={itemPickerOpen}
                aria-controls={itemOptionsId}
                aria-activedescendant={activeItem ? `${itemOptionsId}-${activeItem.id}` : undefined}
                value={itemPickerOpen
                  ? itemSearch
                  : itemSearch || (selected ? `${selected.name} (${qty(selected.quantity)} ${selected.unit} on hand)` : '')}
                onFocus={() => setItemPickerOpen(true)}
                onChange={(event) => {
                  setItemSearch(event.target.value)
                  setForm((previous) => ({ ...previous, item: '' }))
                  setActiveItemIndex(-1)
                  setItemPickerOpen(true)
                }}
                onKeyDown={handleItemKeyDown}
                placeholder={itemPickerOpen ? 'Search items...' : 'Choose or search for an item'}
                autoComplete="off"
                required={!selected}
                disabled={!items}
              />
              <button
                type="button"
                className="stock-item-picker-toggle"
                aria-label={itemPickerOpen ? 'Close item options' : 'Show item options'}
                aria-expanded={itemPickerOpen}
                aria-controls={itemOptionsId}
                disabled={!items}
                onClick={() => {
                  if (itemPickerOpen) {
                    setItemPickerOpen(false)
                  } else {
                    setItemSearch('')
                    setActiveItemIndex(-1)
                    setItemPickerOpen(true)
                    itemSearchRef.current?.focus()
                  }
                }}
              >
                <span className="stock-item-picker-chevron" aria-hidden="true" />
              </button>
            </div>
            {itemPickerOpen && (
              <div className="stock-item-picker-options" id={itemOptionsId} role="listbox" aria-label="Inventory items">
                {filteredItems.length ? filteredItems.map((item, index) => (
                  <div
                    key={item.id}
                    id={`${itemOptionsId}-${item.id}`}
                    className={`stock-item-picker-option${index === activeItemIndex ? ' active' : ''}${String(item.id) === String(form.item) ? ' selected' : ''}`}
                    role="option"
                    aria-selected={String(item.id) === String(form.item)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveItemIndex(index)}
                    onClick={() => chooseItem(item)}
                  >
                    <span>{item.name}</span>
                    <span className="stock-item-picker-on-hand">{qty(item.quantity)} {item.unit} on hand</span>
                  </div>
                )) : <div className="stock-item-picker-empty">No matching items.</div>}
              </div>
            )}
          </div>
        </label>

        <label>
          Quantity{selected ? ` (${selected.unit})` : ''}
          <input
            type="number"
            min="0"
            step="0.000001"
            value={form.quantity}
            onChange={set('quantity')}
            required
          />
        </label>

        {type === 'in' ? (
          <label>
            Supplier
            <input value={form.supplier} onChange={set('supplier')} placeholder="Calaca Fish Port" />
          </label>
        ) : (
          <label>
            Reason
            <select value={form.reason} onChange={set('reason')} required>
              {OUT_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </label>
        )}

        <label>
          Note (optional)
          <input value={form.note} onChange={set('note')} />
        </label>

        <div className="form-actions">
          <button className="btn btn-primary" disabled={busy || !items}>
            {busy ? 'Recording...' : type === 'in' ? 'Record stock in' : 'Record stock out'}
          </button>
        </div>
      </form>
    </>
  )
}