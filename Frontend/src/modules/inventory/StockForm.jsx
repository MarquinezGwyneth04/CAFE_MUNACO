import { useState } from 'react'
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

export default function StockForm({ type, embedded = false }) {
  const [params] = useSearchParams()
  const { data: items, error: loadError, reload } = useFetch('/inventory')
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

  async function submit(event) {
    event.preventDefault()
    setError('')
    setDone('')

    if (!form.item) {
      setError('Choose an item first.')
      return
    }
    if (!form.quantity || Number(form.quantity) <= 0) {
      setError('Enter a quantity greater than zero.')
      return
    }
    if (type === 'out' && selected && Number(form.quantity) > Number(selected.quantity)) {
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
        `${type === 'in' ? 'Received' : 'Removed'} ${qty(form.quantity)} ${result.item.unit} of ${result.item.name}. Now ${qty(result.item.quantity)} ${result.item.unit} on hand.`
      )
      setForm((previous) => ({
        ...previous,
        quantity: '',
        supplier: '',
        note: '',
      }))
      reload()
    } catch (requestError) {
      setError(requestError.message)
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
          subtitle={
            type === 'in'
              ? 'Record supplies you purchased or received.'
              : 'Record supplies that were used or removed.'
          }
        />
      )}
      <form className="panel form narrow" onSubmit={submit}>
        <ErrorBox message={error || loadError} />
        {done && <div className="alert alert-ok" role="status">{done}</div>}

        <label>
          Item
          <select value={form.item} onChange={set('item')} required>
            <option value="">Choose an item</option>
            {items?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({qty(item.quantity)} {item.unit} on hand)
              </option>
            ))}
          </select>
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
            <input
              value={form.supplier}
              onChange={set('supplier')}
              placeholder="Calaca Fish Port"
            />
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
            {busy
              ? 'Recording...'
              : type === 'in'
                ? 'Record stock in'
                : 'Record stock out'}
          </button>
        </div>
      </form>
    </>
  )
}
