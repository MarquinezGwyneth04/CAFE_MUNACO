
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useAuth } from '../../auth.jsx'
import { useFetch } from '../../hooks.js'


function printReceipt() {
  const clearReceiptMode = () => document.body.classList.remove('receipt-printing')
  document.body.classList.add('receipt-printing')
  window.addEventListener('afterprint', clearReceiptMode, { once: true })
  window.print()
}


export default function OrderDetails() {

  // ======================================================
  // WBS 1.2.1 - DISPLAY ORDER DETAILS
  // ======================================================

  const { id } = useParams()
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const { data: o, error, loading, reload } = useFetch(`/orders/${id}`, { poll: 15000 })

  const [actionError, setActionError] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [actionBusy, setActionBusy] = useState(false)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [paymentResolution, setPaymentResolution] = useState('')
  const [inventoryResolution, setInventoryResolution] = useState('')

  const showPrices = user.role !== 'kitchen'
  const autoPrintStarted = useRef(false)

  useEffect(() => {
    if (location.state?.autoPrintReceipt && o && !loading && user.role === 'cashier' && !autoPrintStarted.current) {
      autoPrintStarted.current = true
      setReceiptOpen(true)
      navigate(location.pathname, {
        replace: true,
        state: { ...location.state, autoPrintReceipt: false },
      })
    }
  }, [location, loading, navigate, o, user.role])

  useEffect(() => {
    if (!receiptOpen || !autoPrintStarted.current) return undefined

    const timer = window.setTimeout(() => {
      printReceipt()
      autoPrintStarted.current = false
    }, 0)

    return () => window.clearTimeout(timer)
  }, [receiptOpen])

  // Shared order action handler
  async function run(path, options, after) {
    if (actionBusy) return

    setActionError('')
    setActionBusy(true)

    try {
      await api(path, options)
      after ? after() : reload()
    } catch (e) {
      setActionError(e.message)
    } finally {
      setActionBusy(false)
    }
  }

  }