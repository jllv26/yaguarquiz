import { useCallback, useEffect, useState } from 'react'
import { friendlyError, supabase } from './supabase'

/**
 * Asistencia sin internet: si al guardar una lista no hay conexión, queda guardada en este dispositivo
 * y se envía sola cuando vuelve la conexión (o con «Enviar ahora»). Guardar la misma clase dos veces
 * reemplaza la anterior, tanto aquí como en el servidor.
 */
export interface PendingList {
  key: string
  subjectId: string
  label: string
  date: string
  starts: string | null
  ends: string | null
  topic: string | null
  rows: { student_id: string; status: string }[]
  savedAt: string
  error?: string
}

const KEY = 'yq-att-queue'
const EVT = 'yq-att-queue'

export const isNetworkError = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed|network request failed|conexión/i.test(m)
}

export function readQueue(): PendingList[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as PendingList[]
  } catch {
    return []
  }
}
function write(q: PendingList[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(q))
  } catch {
    /* sin almacenamiento */
  }
  window.dispatchEvent(new Event(EVT))
}

export function enqueueAttendance(p: Omit<PendingList, 'key' | 'savedAt'>) {
  const key = `${p.subjectId}|${p.date}|${p.starts ?? ''}`
  write([...readQueue().filter((x) => x.key !== key), { ...p, key, savedAt: new Date().toISOString() }])
}

let flushing = false
/** Envía lo pendiente; devuelve cuántas listas se enviaron. */
export async function flushAttendance(): Promise<number> {
  if (flushing) return 0
  flushing = true
  let sent = 0
  try {
    for (const p of readQueue()) {
      const { error } = await supabase.rpc('save_attendance', { p_subject: p.subjectId, p_date: p.date, p_starts: p.starts, p_ends: p.ends, p_rows: p.rows, p_topic: p.topic })
      if (!error) {
        write(readQueue().filter((x) => x.key !== p.key))
        sent++
      } else if (isNetworkError(new Error(error.message))) break
      else write(readQueue().map((x) => (x.key === p.key ? { ...x, error: friendlyError(error.message) } : x)))
    }
  } finally {
    flushing = false
  }
  return sent
}

/** Listas pendientes de este dispositivo; se envían solas al volver la conexión. */
export function useAttendanceQueue(onSent?: (n: number) => void) {
  const [items, setItems] = useState<PendingList[]>(readQueue)
  const flush = useCallback(async () => {
    const n = await flushAttendance()
    if (n && onSent) onSent(n)
    return n
  }, [onSent])
  useEffect(() => {
    const sync = () => setItems(readQueue())
    const online = () => void flush()
    window.addEventListener(EVT, sync)
    window.addEventListener('storage', sync)
    window.addEventListener('online', online)
    const t = window.setInterval(() => readQueue().length && navigator.onLine && void flush(), 60_000)
    if (readQueue().length && navigator.onLine) void flush()
    return () => {
      window.removeEventListener(EVT, sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener('online', online)
      window.clearInterval(t)
    }
  }, [flush])
  return { items, flush }
}
