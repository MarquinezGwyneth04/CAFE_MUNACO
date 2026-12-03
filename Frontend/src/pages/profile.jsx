import { useState } from 'react'
import { api } from '../services/api.js'
import { useAuth } from '../auth-context.jsx'
import { ErrorBox, PageHeader } from '../components/ui.jsx'
import { ROLE_LABEL } from '../utils.js'

// [WBS 5.1.3] Implement My Profile.
export default function Profile() {
  const { user, setUser } = useAuth()
  const [name, setName] = useState(user.full_name)
  const [nameMsg, setNameMsg] = useState({ ok: '', err: '' })
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm: '' })
  const [pwMsg, setPwMsg] = useState({ ok: '', err: '' })
  const [ownerPin, setOwnerPin] = useState({ current_password: '', pin: '', confirm_pin: '' })
  const [ownerPinMsg, setOwnerPinMsg] = useState({ ok: '', err: '' })

  async function saveName(e) {
    e.preventDefault()
    setNameMsg({ ok: '', err: '' })
    try {
      const d = await api('/auth/profile', { method: 'PUT', body: { full_name: name } })
      setUser(d.user)
      setNameMsg({ ok: 'Name saved.', err: '' })
    } catch (err) {
      setNameMsg({ ok: '', err: err.message })
    }
  }

  async function savePassword(e) {
    e.preventDefault()
    setPwMsg({ ok: '', err: '' })
    if (pw.new_password !== pw.confirm) return setPwMsg({ ok: '', err: 'The new passwords do not match.' })
    try {
      await api('/auth/password', { method: 'PUT', body: { current_password: pw.current_password, new_password: pw.new_password } })
      setPw({ current_password: '', new_password: '', confirm: '' })
      setPwMsg({ ok: 'Password changed.', err: '' })
    } catch (err) {
      setPwMsg({ ok: '', err: err.message })
    }
  }

  async function saveOwnerPin(e) {
    e.preventDefault()
    setOwnerPinMsg({ ok: '', err: '' })
    if (ownerPin.pin !== ownerPin.confirm_pin) {
      setOwnerPinMsg({ ok: '', err: 'The owner PIN entries do not match.' })
      return
    }
    try {
      await api('/auth/owner-pin', {
        method: 'PUT',
        body: {
          current_password: ownerPin.current_password,
          pin: ownerPin.pin,
          confirm_pin: ownerPin.confirm_pin,
        },
      })
      setOwnerPin({ current_password: '', pin: '', confirm_pin: '' })
      setOwnerPinMsg({ ok: 'Owner authorization PIN saved.', err: '' })
    } catch (err) {
      setOwnerPinMsg({ ok: '', err: err.message })
    }
  }

  return (
    <>
      <PageHeader title="My Profile" subtitle={`${ROLE_LABEL[user.role]} · signed in as ${user.username}`} />
      <div className="grid-2">
        <form className="panel form" onSubmit={saveName}>
          <h2>Your details</h2>
          <ErrorBox message={nameMsg.err} />
          {nameMsg.ok && <div className="alert alert-ok">{nameMsg.ok}</div>}
          <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Username<input value={user.username} disabled /></label>
          <button className="btn btn-primary">Save name</button>
        </form>

        <form className="panel form" onSubmit={savePassword}>
          <h2>Change password</h2>
          <ErrorBox message={pwMsg.err} />
          {pwMsg.ok && <div className="alert alert-ok">{pwMsg.ok}</div>}
          <label>Current password<input type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} autoComplete="current-password" /></label>
          <label>New password<input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} autoComplete="new-password" /></label>
          <label>Confirm new password<input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" /></label>
          <button className="btn btn-primary">Change password</button>
        </form>

        {user.role === 'owner' && (
          <form className="panel form" onSubmit={saveOwnerPin}>
            <h2>Owner authorization PIN</h2>
            <ErrorBox message={ownerPinMsg.err} />
            {ownerPinMsg.ok && <div className="alert alert-ok">{ownerPinMsg.ok}</div>}
            <p className="muted">Set a separate PIN for approving Kitchen order cancellations and pre-preparation edits.</p>
            <label>Current password
              <input
                type="password"
                value={ownerPin.current_password}
                onChange={(e) => setOwnerPin({ ...ownerPin, current_password: e.target.value })}
                autoComplete="current-password"
                required
              />
            </label>
            <label>New PIN (4–12 digits)
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,12}"
                maxLength={12}
                value={ownerPin.pin}
                onChange={(e) => setOwnerPin({ ...ownerPin, pin: e.target.value })}
                autoComplete="new-password"
                required
              />
            </label>
            <label>Confirm PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,12}"
                maxLength={12}
                value={ownerPin.confirm_pin}
                onChange={(e) => setOwnerPin({ ...ownerPin, confirm_pin: e.target.value })}
                autoComplete="new-password"
                required
              />
            </label>
            <button className="btn btn-primary">Save owner PIN</button>
          </form>
        )}
      </div>
    </>
  )
}