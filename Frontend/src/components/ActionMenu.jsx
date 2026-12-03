import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export default function ActionMenu({ label, title = label, className = '', triggerClassName, menuClassName, trigger, children, portal = false }) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState(null)
  const rootRef = useRef(null)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !portal) return undefined

    function positionMenu() {
      const triggerRect = triggerRef.current?.getBoundingClientRect()
      const menuRect = menuRef.current?.getBoundingClientRect()
      if (!triggerRect || !menuRect) return

      const gap = 6
      const edge = 8
      const roomBelow = window.innerHeight - triggerRect.bottom
      const roomAbove = triggerRect.top
      const openAbove = roomBelow < menuRect.height + gap && roomAbove > roomBelow
      const top = openAbove
        ? triggerRect.top - menuRect.height - gap
        : triggerRect.bottom + gap
      const left = triggerRect.right - menuRect.width

      setMenuPosition({
        top: Math.max(edge, Math.min(top, window.innerHeight - menuRect.height - edge)),
        left: Math.max(edge, Math.min(left, window.innerWidth - menuRect.width - edge)),
      })
    }

    positionMenu()
    window.addEventListener('resize', positionMenu)
    window.addEventListener('scroll', positionMenu, true)
    return () => {
      window.removeEventListener('resize', positionMenu)
      window.removeEventListener('scroll', positionMenu, true)
    }
  }, [open, portal])

  const menu = open && (
    <div
      ref={menuRef}
      className={menuClassName}
      style={portal && menuPosition
        ? { position: 'fixed', top: menuPosition.top, left: menuPosition.left, right: 'auto', bottom: 'auto' }
        : undefined}
      onClick={(event) => {
        event.stopPropagation()
        setOpen(false)
      }}
    >
      {children}
    </div>
  )

  return (
    <>
      <div ref={rootRef} className={`${className}${open ? ' is-open' : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          className={triggerClassName}
          aria-label={label}
          title={title}
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation()
            setOpen((currentlyOpen) => !currentlyOpen)
          }}
        >
          {trigger}
        </button>
        {!portal && menu}
      </div>
      {portal && menu && createPortal(menu, document.body)}
    </>
  )
}
