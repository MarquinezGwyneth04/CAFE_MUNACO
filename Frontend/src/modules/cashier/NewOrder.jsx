
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useFetch } from '../../hooks.js'


const BLANK = {
  customer_name: '',
  order_type: 'dine_in',
  table_no: '',
  guests: '',
  scheduled_at: '',
  special_requests: ''
}


// [WBS 1.1.1] IMPLEMENT ORDER CREATION AND EDITING


export function useOrderCreationAndEditing() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: menu, error: menuError } = useFetch('/menu', { poll: 10000 })

  const [form, setForm] = useState(BLANK)
  const [cart, setCart] = useState({})
  const [savedItems, setSavedItems] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(!id)
  const [category, setCategory] = useState('')
  const [menuSearch, setMenuSearch] = useState('')

  // Load existing order for editing
  useEffect(() => {
    if (!id) return

    api(`/orders/${id}`)
      .then((o) => {
        if (o.status !== 'pending') {
          setError('This order was already sent to the kitchen, so it can no longer be edited.')
          return
        }

        setForm({
          customer_name: o.customer_name,
          order_type: o.order_type,
          table_no: o.table_no || '',
          guests: o.guests || '',
          scheduled_at: toLocalInput(o.scheduled_at),
          special_requests: o.special_requests || '',
        })

        setSavedItems(o.items)

        setCart(
          Object.fromEntries(
            o.items.map((i) => [
              i.menu_item_id === null ? `deleted-${i.id}` : i.menu_item_id,
              { qty: i.quantity, notes: i.notes || '' }
            ])
          )
        )

        setReady(true)
      })
      .catch((e) => setError(e.message))
  }, [id])

  const categories = useMemo(
    () => [...new Set((menu || []).map((m) => m.category)),
    [menu]
  )

  const shown = (menu || []).filter((m) => {
    const query = menuSearch.trim().toLowerCase()
    const matchesSearch =
      !query || `${m.name} ${m.category}`.toLowerCase().includes(query)

    return (!category || m.category === category) && matchesSearch
  })

  const lines = Object.keys(cart).map((key) => {
    if (key.startsWith('deleted-')) {
      const saved = savedItems.find(
        (item) => `deleted-${item.id}` === key
      )

      return saved
        ? {
            id: key,
            existingItemId: saved.id,
            name: saved.item_name,
            price: saved.unit_price,
            archived: true
          }
        : null
    }

    const item = (menu || []).find((m) => m.id === Number(key))
    if (!item) return null

    const saved = savedItems.find((i) => i.menu_item_id === item.id)

    const canOrder =
      Boolean(item.is_available) &&
      Boolean(item.has_recipe) &&
      Boolean(item.inventory_available)

    return canOrder
      ? item
      : {
          ...item,
          ...(saved ? { name: saved.item_name, price: saved.unit_price } : {}),
          retainedUnavailable: true,
          stockUnavailable:
            Boolean(item.has_recipe) && !Boolean(item.inventory_available)
        }
  }).filter(Boolean)

  const total = lines.reduce(
    (sum, m) => sum + m.price * cart[m.id].qty,
    0
  )

  const set = (field) => (e) =>
    setForm({ ...form, [field]: e.target.value })

  // Add menu item
  const add = (m) => {
    if (!m.is_available || !m.has_recipe || !m.inventory_available) return

    setCart({
      ...cart,
      [m.id]: {
        qty: (cart[m.id]?.qty || 0) + 1,
        notes: cart[m.id]?.notes || ''
      }
    })
  }

  // Update item quantity
  const change = (m, delta) => {
    if (
      delta > 0 &&
      (!m.is_available || !m.has_recipe || !m.inventory_available)
    ) return

    const next = { ...cart }
    const quantity = (next[m.id]?.qty || 0) + delta

    if (quantity <= 0) delete next[m.id]
    else next[m.id] = { ...next[m.id], qty: quantity }

    setCart(next)
  }

  // Remove item from order
  const removeLine = (id) =>
    setCart((current) => {
      const next = { ...current }
      delete next[id]
      return next
    })

  return {
    id,
    navigate,
    menu,
    menuError,
    form,
    setForm,
    cart,
    savedItems,
    setSavedItems,
    error,
    setError,
    busy,
    setBusy,
    ready,
    setReady,
    category,
    setCategory,
    menuSearch,
    setMenuSearch,
    categories,
    shown,
    lines,
    total,
    set,
    add,
    change,
    removeLine
  }
}

