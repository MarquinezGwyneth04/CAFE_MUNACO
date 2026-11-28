import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth.jsx'
import Layout from './components/Layout.jsx'
import { Loading } from './components/ui.jsx'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Profile from './pages/Profile.jsx'
import Users from './modules/owner/Users.jsx'
import MenuManagement from './modules/kitchen/MenuManagement.jsx'

// [WBS 5.1.2] Implement role-based access.
// Only lets the listed roles open a page (the server checks again for every request)
function Only({ roles, children }) {
  const { user } = useAuth()
  return roles.includes(user.role) ? children : <Navigate to="/dashboard" replace />
}

export default function App() {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/dashboard" replace />} />
      <Route element={<Layout />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/analytics" element={<Navigate to="/dashboard?tab=analytics" replace />} />
        <Route path="/profile" element={<Profile />} />


        {/* Owner */}
        <Route path="/inventory-overview" element={<Only roles={['owner']}><Navigate to="/inventory?tab=overview" replace /></Only>} />
        <Route path="/reports" element={<Navigate to="/dashboard?tab=analytics" replace />} />
        <Route path="/users" element={<Only roles={['owner']}><Users /></Only>} />
        <Route path="/menu-management" element={<Only roles={['owner', 'kitchen']}><MenuManagement /></Only>} />

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  )
}