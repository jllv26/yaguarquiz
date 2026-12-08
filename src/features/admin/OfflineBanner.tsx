import { useQueryClient } from '@tanstack/react-query'
import { CloudOff, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import { useAttendanceQueue } from '../../lib/offlineAttendance'

/** Aviso del panel: sin conexión, y listas de asistencia guardadas en este dispositivo por enviar. */
export function OfflineBanner() {
  const toast = useToast()
  const qc = useQueryClient()
  const [online, setOnline] = useState(() => navigator.onLine)
  const onSent = useCallback(
    (n: number) => {
      toast.success(n === 1 ? 'Lista de asistencia enviada' : `${n} listas de asistencia enviadas`, 'Se guardaron las que estaban en este dispositivo.')
      void qc.invalidateQueries({ queryKey: ['attendance'] })
      void qc.invalidateQueries({ queryKey: ['gradebook'] })
    },
    [toast, qc],
  )
  const { items, flush } = useAttendanceQueue(onSent)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (online && !items.length) return null
  const failed = items.filter((i) => i.error)
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9A23A]/40 bg-[#C9A23A]/15 px-4 py-2 text-sm">
      <span className="flex items-center gap-2">
        <CloudOff className="size-4 shrink-0" />
        {!online && 'Sin conexión: puede seguir tomando lista; se guarda en este dispositivo. '}
        {items.length > 0 && (
          <span>
            <b>{items.length}</b> {items.length === 1 ? 'lista de asistencia por enviar' : 'listas de asistencia por enviar'} ({items.map((i) => i.date).join(', ')})
            {failed.length > 0 && <span className="text-[#8B1A1A]"> · {failed[0].error}</span>}
          </span>
        )}
      </span>
      {online && items.length > 0 && (
        <button
          onClick={async () => {
            setBusy(true)
            await flush()
            setBusy(false)
          }}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-md bg-[#1F3864] px-3 py-1 text-xs font-semibold text-white disabled:opacity-60"
        >
          <RefreshCw className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} /> Enviar ahora
        </button>
      )}
    </div>
  )
}
