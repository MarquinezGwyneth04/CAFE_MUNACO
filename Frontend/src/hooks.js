import { useCallback, useEffect, useState } from 'react'
import { api } from './services/api.js'

export function useFetch(path, { poll } = {}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    async function load() {
      setLoading(true)
      setError('')
      try {
        const result = await api(path)
        if (active) setData(result)
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    load()
    const interval = poll ? window.setInterval(load, poll) : null
    return () => {
      active = false
      controller.abort()
      if (interval) window.clearInterval(interval)
    }
  }, [path, poll, revision])

  return { data, error, loading, reload }
}
