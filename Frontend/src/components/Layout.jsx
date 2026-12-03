import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth-context.jsx'
import { NAV } from '../nav.js'
import { ROLE_LABEL } from '../utils.js'
import Icon from './Icon.jsx'

// Implement role-based access.
export default function Layout() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [landscapeNavHidden, setLandscapeNavHidden] = useState(false)
  const location = useLocation()

  return (
    <div className={`shell ${user.role === 'owner' ? 'owner-shell' : ''}${user.role === 'cashier' ? ' cashier-shell' : ''}${user.role === 'kitchen' ? ' kitchen-shell' : ''}${landscapeNavHidden ? ' landscape-nav-hidden' : ''}`}>
      <button
        className="landscape-nav-toggle"
        type="button"
        onClick={() => setLandscapeNavHidden((hidden) => !hidden)}
        aria-label={landscapeNavHidden ? 'Show navigation' : 'Hide navigation'}
        title={landscapeNavHidden ? 'Show navigation' : 'Hide navigation'}
      >
        <Icon name={landscapeNavHidden ? 'menu' : 'arrowLeft'} size={19} />
      </button>
      <button className="menu-btn" onClick={() => setOpen(!open)} aria-label="Open menu">
        <Icon name="menu" size={22} />
      </button>

      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <Icon name="cup" size={24} />
          <span>Cafe Munaco</span>
        </div>

        <nav onClick={() => setOpen(false)}>
          {NAV[user.role].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end ?? false} className={({ isActive }) => (
              isActive
              || location.state?.from === item.to
              || (user.role === 'cashier' && item.to === '/orders' && location.pathname.startsWith('/orders/') && location.pathname !== '/orders/new')
                ? 'active'
                : ''
            )}>
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="who">
          <div className="who-profile">
            <div className="who-identity">
              <strong>{user.full_name}</strong>
              <span>{ROLE_LABEL[user.role]}</span>
            </div>
            <button className="who-logout-icon" onClick={logout} aria-label="Sign out" title="Sign out">
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>

      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}