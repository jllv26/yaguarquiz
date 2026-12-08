import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Circle, Copy, FileText, Lock, ScrollText, ShieldCheck, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Field'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { closingOverview, privacyCleanup, type CleanupCategory } from '../../lib/api/security'
import { cn } from '../../lib/cn'
import { fmtDay } from '../../lib/dates'
import { friendlyError } from '../../lib/supabase'
import { GradebookClosure } from './GradebookClosure'

const CLEANUP_LABELS: Record<CleanupCategory, { title: string; what: string }> = {
  messages: { title: 'Consultas privadas', what: 'Los mensajes entre usted y cada estudiante.' },
  submissions: { title: 'Enlaces de las entregas', what: 'El enlace y el comentario. Se conserva la fecha (sirve para el atraso).' },
  leaves: { title: 'Motivos de las licencias', what: 'El motivo, la evidencia y su respuesta. Se conservan fechas y estado.' },
  announcements: { title: 'Avisos del curso', what: 'Los avisos publicados en Mi aula.' },
  redemptions: { title: 'Canjes de premios ya decididos', what: 'El historial de canjes. Las monedas no cambian.' },
  logs: { title: 'Registros técnicos', what: 'Intentos fallidos de acceso y correos ya enviados.' },
  contacts: { title: 'Datos de contacto', what: 'Celular, dirección y correos extra de quien ya no cursa otra materia abierta.' },
}
const ORDER: CleanupCategory[] = ['messages', 'submissions', 'leaves', 'announcements', 'redemptions', 'logs', 'contacts']

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-5">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
        <span className={cn('grid size-6 place-items-center rounded-full text-xs font-bold text-white', done ? 'bg-[#1E6B3A]' : 'bg-[#1F3864]')}>
          {done ? <CheckCircle2 className="size-4" /> : n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * Asistente de cierre de gestión: 1) revisar pendientes, 2) acta y cierre de libreta,
 * 3) limpieza de datos personales que ya no hacen falta, 4) preparar la próxima gestión.
 */
export function ClosingTab({ subjectId, code }: { subjectId: string; code: string }) {
  const q = useQuery({ queryKey: ['closing', subjectId], queryFn: () => closingOverview(subjectId) })
  const qc = useQueryClient()
  const toast = useToast()
  const [picked, setPicked] = useState<CleanupCategory[] | null>(null)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)

  if (q.isLoading || !q.data) return <Skeleton className="h-96" />
  const o = q.data
  const p = o.pending
  const pendingRows: [string, number, string][] = [
    ['Entregas sin calificar', p.ungraded, '/admin/curso/tareas'],
    ['Detalles sin finalizar la revisión', p.open_details, '/admin/curso/calificaciones?vista=estructura'],
    ['Detalles con notas sin publicar', p.unpublished, '/admin/curso/calificaciones?vista=estructura'],
    ['Licencias por decidir', p.leaves, '/admin/curso/licencias'],
    ['Canjes de premios por decidir', p.redemptions, '/admin/curso/monedas'],
    ['Consultas sin responder', p.messages, '/admin/curso/consultas'],
  ]
  const pendingTotal = pendingRows.reduce((a, r) => a + r[1], 0)
  const available = ORDER.filter((k) => (o.cleanup[k] ?? 0) > 0)
  const sel = picked ?? available
  const selTotal = sel.reduce((a, k) => a + (o.cleanup[k] ?? 0), 0)
  const closed = !!o.closed_at
  const cleaned = o.log.length > 0

  async function run() {
    setBusy(true)
    try {
      const r = await privacyCleanup(subjectId, sel, typed)
      const total = Object.values(r).reduce((a, n) => a + (n ?? 0), 0)
      toast.success('Limpieza hecha', `${total} ${total === 1 ? 'dato borrado' : 'datos borrados'}. Notas, asistencia y acta intactas.`)
      setOpen(false)
      setTyped('')
      setPicked(null)
      await qc.invalidateQueries()
    } catch (e) {
      toast.error('No se pudo limpiar', friendlyError((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-ink-soft">
        Al terminar el semestre: revise lo pendiente, emita el acta, cierre la libreta y borre los datos personales que ya no hacen falta. Las
        notas, la asistencia y el acta <strong>se conservan siempre</strong>.
      </p>

      <Step n={1} done={pendingTotal === 0} title="Revisar lo pendiente">
        {pendingTotal === 0 ? (
          <p className="flex items-center gap-2 text-sm text-[#1E6B3A] dark:text-emerald-300">
            <CheckCircle2 className="size-4" /> No queda nada pendiente.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {pendingRows.map(([label, n, to]) => (
              <li key={label} className="flex items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-2">
                  {n > 0 ? <AlertTriangle className="size-4 text-[#B8860B]" /> : <Circle className="size-4 text-ink-soft/50" />}
                  {label}
                </span>
                {n > 0 ? (
                  <Link to={to} className="font-semibold text-[#1F3864] underline dark:text-sky-300">
                    {n} · revisar
                  </Link>
                ) : (
                  <span className="text-ink-soft">0</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Step>

      <Step n={2} done={closed} title="Emitir el acta y cerrar la libreta">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/acta/${subjectId}`} target="_blank">
            <Button variant="secondary" size="sm">
              <FileText className="size-4" /> Acta (PDF)
            </Button>
          </Link>
          <Link to={`/boletin/${subjectId}`} target="_blank">
            <Button variant="secondary" size="sm">
              <ScrollText className="size-4" /> Boletines (PDF)
            </Button>
          </Link>
          {!closed && <GradebookClosure subjectId={subjectId} mode="button" />}
        </div>
        {!closed && pendingTotal > 0 && (
          <p className="mt-3 flex items-center gap-2 text-sm text-[#8a6508] dark:text-amber-300">
            <AlertTriangle className="size-4" /> Quedan {pendingTotal} pendientes en el paso 1. Puede cerrar igual, pero conviene revisarlos antes.
          </p>
        )}
        {closed && (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
            <Lock className="size-4" /> Libreta cerrada el {fmtDay(o.closed_at!)}. Nadie puede cambiar notas ni asistencia.
          </p>
        )}
      </Step>

      <Step n={3} done={closed && cleaned && available.length === 0} title="Borrar datos personales que ya no hacen falta">
        {!closed ? (
          <p className="text-sm text-ink-soft">Se habilita cuando la libreta esté cerrada.</p>
        ) : available.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-[#1E6B3A] dark:text-emerald-300">
            <ShieldCheck className="size-4" /> No hay datos personales por borrar en esta asignatura.
          </p>
        ) : (
          <>
            <ul className="mb-4 flex flex-col gap-2">
              {available.map((k) => (
                <li key={k}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2 text-sm hover:bg-ink/[0.03]">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-[#1F3864]"
                      checked={sel.includes(k)}
                      onChange={(e) => setPicked(e.target.checked ? [...sel, k] : sel.filter((x) => x !== k))}
                    />
                    <span className="flex-1">
                      <span className="font-medium">{CLEANUP_LABELS[k].title}</span>{' '}
                      <span className="text-ink-soft">({o.cleanup[k]})</span>
                      <span className="block text-xs text-ink-soft">{CLEANUP_LABELS[k].what}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <Button variant="danger" disabled={sel.length === 0} onClick={() => setOpen(true)}>
              <Trash2 className="size-4" /> Borrar {selTotal} {selTotal === 1 ? 'dato' : 'datos'}
            </Button>
          </>
        )}
        {o.log.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">Limpiezas hechas</p>
            <ul className="flex flex-col gap-1 text-xs text-ink-soft">
              {o.log.map((l, i) => (
                <li key={i}>
                  {fmtDay(l.at)} · {l.categories.map((c) => `${CLEANUP_LABELS[c]?.title ?? c} (${l.counts[c] ?? 0})`).join(', ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Step>

      <Step n={4} done={false} title="Preparar la próxima gestión">
        <p className="mb-3 text-sm text-ink-soft">
          Cree la asignatura del nuevo período en «Asignaturas y períodos» y, desde su Estructura, copie los rubros, detalles, temas y horario de
          esta.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/asignaturas">
            <Button variant="secondary" size="sm">
              <Copy className="size-4" /> Asignaturas y períodos
            </Button>
          </Link>
          <Link to="/admin/curso/monedas">
            <Button variant="ghost" size="sm" title="Datos anónimos para la tesis, antes de pasar de gestión">
              Exportación anónima para la tesis
            </Button>
          </Link>
        </div>
      </Step>

      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        title="Confirmar la limpieza"
        subtitle="Esto no se puede deshacer."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => void run()} disabled={busy || typed.trim().toUpperCase() !== code.trim().toUpperCase()}>
              <Trash2 className="size-4" /> Borrar definitivamente
            </Button>
          </div>
        }
      >
        <p className="mb-2 text-sm">Se borrarán {selTotal} datos:</p>
        <ul className="mb-3 list-disc pl-5 text-sm text-ink-soft">
          {sel.map((k) => (
            <li key={k}>
              {CLEANUP_LABELS[k].title} ({o.cleanup[k]})
            </li>
          ))}
        </ul>
        <p className="mb-3 text-sm text-ink-soft">Notas, asistencia, licencias (fechas y estado), monedas y el acta se conservan.</p>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">
            Escriba la sigla <strong>{code}</strong> para confirmar
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="rounded-lg border border-ink/15 bg-white px-3 py-2 dark:bg-white/5"
            autoComplete="off"
          />
        </label>
      </Modal>
    </div>
  )
}
