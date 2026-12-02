import { useEffect, useRef, useState } from 'react'
import { useFetch } from '../../hooks.js'
import { Empty, ErrorBox, Loading, StatCard } from '../../components/ui.jsx'
import { formatCurrencyAxis, ORDER_TYPES, qty } from '../../utils.js'
import Icon from '../../components/Icon.jsx'

const monthLabel = (value) => new Date(`${value}-01T00:00:00`).toLocaleDateString('en-PH', { month: 'short' })
const selectedMonthLabel = (value) => new Date(`${value}-01T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
const reportPeso = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      maximumFractionDigits: 0,
    }).format(amount)
    : String(value ?? '')
}

function OrderTypeChart({ rows, days }) {
  const counts = new Map(rows.map((row) => [row.order_type, Number(row.orders) || 0]))
  const types = ['dine_in', 'takeout', 'reservation'].map((type) => ({
    type,
    label: ORDER_TYPES[type],
    orders: counts.get(type) || 0,
  }))
  const maxOrders = Math.max(1, ...types.map((type) => type.orders))

  return (
    <section className="stat order-type-chart" aria-label={`Served orders by type in the last ${days} days`}>
      <div className="order-type-chart-heading">
        <strong>Order types</strong>
        <span className="stat-label">(last {days} days)</span>
      </div>
      <ul className="order-type-chart-list">
        {types.map((item) => (
          <li key={item.type}>
            <span>{item.label}</span>
            <span className="order-type-chart-track" aria-hidden="true">
              <span style={{ width: `${(item.orders / maxOrders) * 100}%` }} />
            </span>
            <strong>{qty(item.orders)}</strong>
          </li>
        ))}
      </ul>
    </section>
  )
}

function dailySeries(rows, days) {
  const salesByDay = new Map(rows.map((row) => [row.day, row]))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - (days - index - 1))
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return salesByDay.get(day) || { day, sales: 0, orders: 0 }
  })
}

function monthlySeries(rows, year) {
  const salesByMonth = new Map(rows.map((row) => [row.period, row]))
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(year, index, 1)
    const period = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    return salesByMonth.get(period) || { period, sales: 0, orders: 0 }
  })
}

function yearlySeries(rows) {
  const salesByYear = new Map(rows.map((row) => [String(row.period), row]))
  const currentYear = new Date().getFullYear()
  return Array.from({ length: 5 }, (_, index) => {
    const period = String(currentYear - 4 + index)
    return salesByYear.get(period) || { period, sales: 0, orders: 0 }
  })
}

function MonthPicker({ value, currentMonth, onChange }) {
  const [isOpen, setIsOpen] = useState(false)
  const [visibleYear, setVisibleYear] = useState(Number(value.slice(0, 4)))
  const pickerRef = useRef(null)
  const maxYear = Number(currentMonth.slice(0, 4))
  const monthNames = Array.from({ length: 12 }, (_, index) => (
    new Date(2000, index, 1).toLocaleDateString('en-PH', { month: 'long' })
  ))

  useEffect(() => {
    if (!isOpen) return undefined

    const closeOnOutsideClick = (event) => {
      if (!pickerRef.current?.contains(event.target)) setIsOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  const openPicker = () => {
    setVisibleYear(Number(value.slice(0, 4)))
    setIsOpen((open) => !open)
  }

  return (
    <div className="report-month-picker" ref={pickerRef}>
      <button
        type="button"
        className="btn report-month-trigger"
        aria-label={`Select analytics month, currently ${selectedMonthLabel(value)}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={openPicker}
      >
        <Icon name="calendar" size={17} />
        <span>{selectedMonthLabel(value)}</span>
        <span className="report-month-trigger-caret" aria-hidden="true" />
      </button>
      {isOpen && (
        <div className="report-month-popover" role="dialog" aria-label="Choose a month">
          <div className="report-month-popover-header">
            <button
              type="button"
              className="report-month-nav"
              aria-label="Previous year"
              disabled={visibleYear <= 2000}
              onClick={() => setVisibleYear((current) => current - 1)}
            >
              <Icon name="arrowLeft" size={16} />
            </button>
            <strong>{visibleYear}</strong>
            <button
              type="button"
              className="report-month-nav"
              aria-label="Next year"
              disabled={visibleYear >= maxYear}
              onClick={() => setVisibleYear((current) => Math.min(current + 1, maxYear))}
            >
              <Icon name="arrowLeft" size={16} />
            </button>
          </div>
          <div className="report-month-grid">
            {monthNames.map((name, index) => {
              const candidate = `${visibleYear}-${String(index + 1).padStart(2, '0')}`
              const isFuture = candidate > currentMonth
              const isSelected = candidate === value
              return (
                <button
                  type="button"
                  key={name}
                  className={`report-month-option${isSelected ? ' is-selected' : ''}`}
                  aria-pressed={isSelected}
                  disabled={isFuture}
                  onClick={() => {
                    onChange(candidate)
                    setIsOpen(false)
                  }}
                >
                  {name.slice(0, 3)}
                </button>
              )
            })}
          </div>
          <div className="report-month-popover-footer">
            <span>{selectedMonthLabel(value)}</span>
            <button
              type="button"
              disabled={currentMonth === value}
              onClick={() => {
                onChange(currentMonth)
                setVisibleYear(maxYear)
                setIsOpen(false)
              }}
            >
              This month
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function SalesChart({ title, subtitle, rows, periodLabel, minColumnWidth, plain = false }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.sales) || 0))
  const peakIndex = rows.reduce((highest, row, index) => (
    Number(row.sales) > Number(rows[highest]?.sales || 0) ? index : highest
  ), 0)
  const totalSales = rows.reduce((total, row) => total + (Number(row.sales) || 0), 0)
  return (
    <section className={`panel report-sales-panel${plain ? ' report-sales-chart-plain' : ''}`}>
      <div className="report-chart-heading">
        <div>
          <h2>{title}</h2>
          <span className="muted">{subtitle}</span>
        </div>
        <div className="report-chart-total">
          <span className="muted">Period sales</span>
          <strong>{reportPeso(totalSales)}</strong>
        </div>
      </div>
      <div className={`report-chart-scroll${minColumnWidth ? ' is-scrollable' : ''}`}>
          <div
            className="report-chart"
            style={{
              gridTemplateColumns: `repeat(${rows.length}, minmax(${minColumnWidth || 0}px, 1fr))`,
              minWidth: minColumnWidth ? `${rows.length * minColumnWidth}px` : undefined,
            }}
            role="img"
            aria-label={`${title} chart`}
          >
            {rows.map((row) => (
              <div
                className={`report-chart-column${!plain && max > 0 && rows[peakIndex] === row ? ' is-peak' : ''}`}
                key={row.period}
                title={`${periodLabel(row.period)}: ${reportPeso(row.sales)} from ${qty(row.orders)} orders`}
              >
                <span className="report-chart-value">{formatCurrencyAxis(row.sales)}</span>
                <div className="report-chart-track">
                  <div className="report-chart-bar" style={{ height: `${Math.max(3, ((Number(row.sales) || 0) / max) * 100)}%` }} />
                </div>
                <span className="report-chart-label">{periodLabel(row.period)}</span>
              </div>
            ))}
          </div>
      </div>
    </section>
  )
}

const CATEGORY_COLORS = ['#9d5538', '#c89755', '#6f8059', '#68818b', '#80647e', '#c17855', '#a7a35b', '#6e665e']

function CategoryChart({ rows, month }) {
  const total = rows.reduce((sum, row) => sum + Number(row.sales || 0), 0)
  const { slices } = rows.reduce((result, row, index) => {
    const start = result.position
    const end = start + (total ? (Number(row.sales || 0) / total) * 100 : 0)
    return {
      position: end,
      slices: [...result.slices, {
        ...row,
        color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
        start,
        end,
      }],
    }
  }, { position: 0, slices: [] })
  const gradient = slices.map((slice) => `${slice.color} ${slice.start}% ${slice.end}%`).join(', ')

  return (
    <section className="panel report-category-panel">
      <div className="report-chart-heading">
        <h2>Sales by menu category</h2>
        <span className="muted">{selectedMonthLabel(month)}</span>
      </div>
      <div className="category-chart-layout">
        <div
          className={`category-donut${total === 0 ? ' is-empty' : ''}`}
          style={total > 0 ? { background: `conic-gradient(${gradient})` } : undefined}
          role="img"
          aria-label={`Doughnut chart of sales by menu category, total ${reportPeso(total)}`}
        >
          <div className="category-donut-hole"><strong>{reportPeso(total)}</strong><span>Total sales</span></div>
        </div>
        {rows.length === 0 || total === 0 ? <Empty>No served sales in {selectedMonthLabel(month)}.</Empty> : (
          <ul className="category-legend">
            {slices.map((slice) => (
              <li key={slice.category}>
                <span className="category-legend-name"><i style={{ backgroundColor: slice.color }} />{slice.category}</span>
                <strong>{reportPeso(slice.sales)}</strong>
                <span className="muted">{Math.round((Number(slice.sales) / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function BestSellingChart({ rows, month }) {
  const max = Math.max(1, ...rows.map((item) => Number(item.quantity) || 0))
  return (
    <section className="panel report-best-selling-panel">
      <div className="report-chart-heading">
        <h2>Best-selling items</h2>
        <span className="muted">{selectedMonthLabel(month)}</span>
      </div>
      {rows.length === 0 ? (
        <div className="best-selling-empty-chart" role="img" aria-label={`Best-selling items chart with no served items in ${selectedMonthLabel(month)}`}>
          <div className="best-selling-empty-plot" aria-hidden="true" />
          <span className="best-selling-empty-message">No served items in {selectedMonthLabel(month)}.</span>
          <span className="best-selling-empty-axis">Units sold <b>0</b></span>
        </div>
      ) : (
        <ol className="best-selling-list">
          {rows.map((item, index) => (
            <li key={item.item_name}>
              <div className="best-selling-label"><strong>{index + 1}. {item.item_name}</strong><span>{qty(item.quantity)} sold · {reportPeso(item.sales)}</span></div>
              <div className="hbar"><div style={{ width: `${(Number(item.quantity) / max) * 100}%` }} /></div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function getSalesAxisScale(rows) {
  const maxSales = Math.max(0, ...rows.map((row) => Number(row.sales) || 0))
  const roughStep = maxSales / 5
  const magnitude = roughStep > 0 ? 10 ** Math.floor(Math.log10(roughStep)) : 1
  const normalizedStep = roughStep / magnitude
  const niceStep = Math.max(1, (normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 5 ? 5 : 10) * magnitude)
  const max = Math.max(1, Math.ceil(maxSales / niceStep) * niceStep)
  return { max, step: niceStep }
}

function DailyLineChart({ rows, days }) {
  const chartRef = useRef(null)
  const [width, setWidth] = useState(700)
  const [activeIndex, setActiveIndex] = useState(null)
  useEffect(() => {
    if (!chartRef.current) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(320, entry.contentRect.width)))
    observer.observe(chartRef.current)
    return () => observer.disconnect()
  }, [])

  const height = 280
  const { max, step } = getSalesAxisScale(rows)
  const left = Math.max(58, Math.ceil(formatCurrencyAxis(max).length * 6.5 + 12))
  const right = 16
  const top = 18
  const bottom = 42
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const baseline = top + plotHeight
  const slotWidth = rows.length ? plotWidth / rows.length : plotWidth
  const tickCount = Math.ceil(max / step)
  const points = rows.map((row, index) => ({
    ...row,
    x: left + slotWidth * (index + 0.5),
    y: top + plotHeight - ((Number(row.sales) || 0) / max) * plotHeight,
  }))
  const labelStep = Math.max(1, Math.ceil(rows.length / 8))
  const linePath = points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`
    const previous = points[index - 1]
    const beforePrevious = points[index - 2] || previous
    const next = points[index + 1] || point
    const tension = 0.5
    const control1X = previous.x + (point.x - beforePrevious.x) / 6 * tension
    const control1Y = previous.y + (point.y - beforePrevious.y) / 6 * tension
    const control2X = point.x - (next.x - previous.x) / 6 * tension
    const control2Y = point.y - (next.y - previous.y) / 6 * tension
    return `${path} C ${control1X} ${control1Y}, ${control2X} ${control2Y}, ${point.x} ${point.y}`
  }, '')
  const activePoint = activeIndex === null ? null : points[activeIndex]
  const areaPath = points.length > 1
    ? `${linePath} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
    : ''
  const tooltipWidth = 174
  const tooltipX = activePoint ? Math.min(Math.max(left, activePoint.x - tooltipWidth / 2), width - right - tooltipWidth) : 0
  const tooltipY = activePoint ? (activePoint.y > 86 ? activePoint.y - 70 : activePoint.y + 18) : 0

  return (
    <section className="panel report-daily-panel">
      <div className="report-chart-heading">
        <div>
          <h2>Sales per day</h2>
          <span className="muted">Last {days} days</span>
        </div>
        <div className="report-chart-total">
          <span className="muted">Period sales</span>
          <strong>{reportPeso(rows.reduce((total, row) => total + (Number(row.sales) || 0), 0))}</strong>
        </div>
      </div>
      {rows.length === 0 ? <Empty>No served sales in this period.</Empty> : (
        <div className="report-line-wrap" ref={chartRef}>
          <svg className="report-line-chart" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Line graph of sales per day for the last ${days} days`}>
            <defs>
              <linearGradient id="report-sales-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#b66a47" stopOpacity=".24" />
                <stop offset="100%" stopColor="#b66a47" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {Array.from({ length: tickCount + 1 }, (_, index) => {
              const value = max - step * index
              const y = top + (value / max) * plotHeight
              return (
                <g key={value}>
                  <line x1={left} x2={width - right} y1={y} y2={y} className="report-line-grid" />
                  <text x={left - 8} y={y + 4} textAnchor="end" className="report-line-axis-label">{formatCurrencyAxis(value)}</text>
                </g>
              )
            })}
            {areaPath && <path d={areaPath} className="report-line-area" />}
            {points.length > 1 && <path d={linePath} className="report-line-path" />}
            {points.map((point, index) => (
              <rect
                key={`${point.day}-hover`}
                x={left + slotWidth * index}
                y={top}
                width={slotWidth}
                height={plotHeight}
                className="report-line-hover-column"
                tabIndex="0"
                role="button"
                aria-label={`${point.day}: sales ${reportPeso(point.sales)}, ${qty(point.orders)} orders`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                onClick={() => setActiveIndex(index)}
              />
            ))}
            {points.map((point, index) => (
              <g key={point.day}>
                <circle cx={point.x} cy={point.y} r="5" className="report-line-dot" />
                {(index % labelStep === 0 || index === points.length - 1) && (
                  <text x={point.x} y={height - 12} textAnchor="middle" className="report-line-axis-label">
                    {new Date(`${point.day}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            ))}
            {activePoint && (
              <g className="report-line-tooltip" aria-hidden="true" pointerEvents="none">
                <line x1={activePoint.x} x2={activePoint.x} y1={top} y2={baseline} className="report-line-guide" />
                <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height="56" rx="8" className="report-line-tooltip-box" />
                <text x={tooltipX + 12} y={tooltipY + 20} className="report-line-tooltip-date">
                  {new Date(`${activePoint.day}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                </text>
                <text x={tooltipX + 12} y={tooltipY + 41} className="report-line-tooltip-sales">Sales: {reportPeso(activePoint.sales)}</text>
              </g>
            )}
          </svg>
        </div>
      )}
    </section>
  )
}

// [WBS 4.2.1] Calculate and display sales summaries and trend charts.
// [WBS 4.2.2] Identify best-selling items and sales by category.
export default function Reports() {
  const days = 7
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const currentMonth = (() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })()
  const year = Number(month.slice(0, 4))
  const { data: r, error, loading } = useFetch(`/reports/summary?days=${days}&year=${year}&month=${month}`)
  const dailyRows = dailySeries(r?.daily || [], days)
  const monthlyRows = monthlySeries(r?.monthly || [], year)
  const yearlyRows = yearlySeries(r?.yearly || [])

  return (
    <div className="reports-page">
      <div className="page-head reports-toolbar">
        <div className="report-print-heading">
          <span>Cafe Munaco</span>
          <h1>Sales analytics</h1>
        </div>
        <MonthPicker value={month} currentMonth={currentMonth} onChange={setMonth} />
        <button type="button" className="btn report-print-button" onClick={() => window.print()}>
          <Icon name="printer" size={18} />
          <span>Print report</span>
        </button>
      </div>

      <ErrorBox message={error} />
      {loading && !r && <Loading />}
      {r && (
        <>
          <div className="reports-summary-layout">
            <section className="panel report-total-revenue">
              <div className="report-total-revenue-heading">
                <h2>Revenue for {selectedMonthLabel(month)}</h2>
                <span className="report-total-revenue-icon"><Icon name="chart" size={21} /></span>
              </div>
              <strong className="report-total-revenue-value">{reportPeso(r.overview.selected_month_revenue)}</strong>
              <span className="report-total-revenue-caption">From served orders</span>
            </section>
            <div className="stats reports-summary-stats">
              <StatCard label={`Sales (last ${days} days)`} value={reportPeso(r.totals.sales)} />
              <StatCard label={`Orders served (last ${days} days)`} value={qty(r.totals.orders)} />
              <StatCard label={`Products sold (last ${days} days)`} value={qty(r.totals.items_sold)} />
              <OrderTypeChart rows={r.totals.order_types || []} days={days} />
            </div>
          </div>
        </>
      )}

      <DailyLineChart rows={dailyRows} days={days} />

      <div className="grid-2 reports-sales-grid">
        <SalesChart
          title="Monthly sales"
          subtitle={String(year)}
          rows={monthlyRows}
          periodLabel={monthLabel}
          plain
        />
        <SalesChart title="Yearly sales" subtitle="Last 5 years" rows={yearlyRows} periodLabel={(year) => year} plain />
      </div>

      <div className="grid-2 reports-detail-grid">
        <CategoryChart rows={r?.by_category || []} month={month} />
        <BestSellingChart rows={r?.top_items || []} month={month} />
      </div>
    </div>
  )
}