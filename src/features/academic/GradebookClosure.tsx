import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { gradebookStatus, setGradebookClosed } from '../../lib/api/security'
import { fmtDay } from '../../lib/dates'
import { friendlyError } from '../../lib/supabase'

/** Hook: estado de cierre de la libreta (acta emitida) de una asignatura. */
export function useGradebookClosure(subjectId: string) {
  return useQuery({ queryKey: ['gradebook-status', subjectId], queryFn: () => gradebookStatus(subjectId) })
}

/**
 * Franja de la libreta para cerrarla al emitir el acta o reabrirla con un motivo.
 * Cerrada: el servidor rechaza cualquier cambio de notas, asistencia o licencias.
 */
export function GradebookClosure({ subjectId, mode = 'banner' }: { subjectId: string; mode?: 'banner' | 'button' }) {
  const st = useGradebookClosure(subjectId)
  const qc = useQueryClient()
  const toast = useToast()
  const [action, setMode] = useState<'close' | 'reopen' | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const closedAt = st.data?.closed_at ?? null

  async function apply() {
    setBusy(true)
    try {
      await setGradebookClosed(subjectId, action === 'close', action === 'reopen' ? reason : undefined)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['gradebook-status', subjectId] }),
        qc.invalidateQueries({ queryKey: ['gradebook', subjectId] }),
        qc.invalidateQueries({ queryKey: ['closing', subjectId] }),
      ])
      toast.success(action === 'close' ? 'Libreta cerrada' : 'Libreta reabierta', action === 'close' ? 'Ya no se pueden cambiar notas ni asistencia.' : 'Recuerde cerrarla otra vez al corregir.')
      setMode(null)
      setReason('')
    } catch (e) {
      toast.error('No se pudo cambiar', friendlyError((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (st.isLoading || st.data === null) return null
  if (mode === 'banner' && !closedAt) return null
  if (mode === 'button' && closedAt) return null
  return (
    <>
      {closedAt ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1F3864]/25 bg-[#1F3864]/[0.06] px-4 py-3 text-sm dark:border-sky-300/30 dark:bg-sky-300/10">
          <span className="flex items-center gap-2 font-medium text-[#1F3864] dark:text-sky-200">
            <Lock className="size-4" aria-hidden /> Libreta cerrada el {fmtDay(closedAt)} (acta emitida). Las notas y la asistencia no se pueden cambiar.
          </span>
          <Button size="sm" variant="secondary" onClick={() => setMode('reopen')}>
            <LockOpen className="size-4" /> Reabrir con motivo
          </Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setMode('close')} title="Al emitir el acta: bloquea cambios de notas y asistencia">
          <Lock className="size-4" /> Cerrar libreta
        </Button>
      )}

      <Modal
        open={action !== null}
        onClose={() => !busy && setMode(null)}
        title={action === 'close' ? 'Cerrar la libreta' : 'Reabrir la libreta'}
        subtitle={action === 'close' ? 'Úselo cuando ya entregó el acta de notas.' : 'Quedará registrado el motivo, con fecha y hora.'}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void apply()} disabled={busy || (action === 'reopen' && reason.trim().length < 10)}>
              {action === 'close' ? 'Cerrar libreta' : 'Reabrir'}
            </Button>
          </div>
        }
      >
        {action === 'close' ? (
          <p className="text-sm text-ink-soft">
            Mientras esté cerrada, nadie podrá cambiar notas, detalles, asistencia ni licencias de esta asignatura, ni por error. Podrá reabrirla
            más adelante escribiendo el motivo (por ejemplo, un reclamo aceptado).
          </p>
        ) : (
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Motivo de la reapertura</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={300}
              placeholder="Ej.: Corrección de la nota del 2.º parcial por reclamo aceptado"
              className="rounded-lg border border-ink/15 bg-white px-3 py-2 dark:bg-white/5"
            />
            <span className="text-xs text-ink-soft">Al menos 10 letras.</span>
          </label>
        )}
        {(st.data?.log.length ?? 0) > 0 && (
          <div className="mt-4 border-t border-ink/10 pt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">Historial</p>
            <ul className="flex flex-col gap-1 text-xs text-ink-soft">
              {st.data!.log.slice(0, 6).map((l, i) => (
                <li key={i}>
                  {fmtDay(l.at)} · {l.action === 'close' ? 'Cerrada' : 'Reabierta'}
                  {l.reason ? ` — ${l.reason}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </>
  )
}
