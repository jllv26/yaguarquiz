import { Lock, Search, UserX, ShieldCheck, Save } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useEnrolled } from '../../lib/api/academic'
import { TERM_NAME, useCloseDetail, useDetailScores, useSaveDetailScores, type Detail, type ScoreInput, type StructureItem } from '../../lib/api/structure'
import { cn } from '../../lib/cn'

type Status = 'graded' | 'missing' | 'excused' | 'none'
interface Cell {
  points: string
  status: Status
  feedback: string
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-BO')
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * «Registrar avance»: nota de cada estudiante en un detalle, en puntos.
 * Atajos: Máx, «No presentó» (0) y «Justificado» (no cuenta en el promedio).
 */
export function DetailGradeModal({ subjectId, item, detail, onClose }: { subjectId: string; item: StructureItem; detail: Detail; onClose: () => void }) {
  const toast = useToast()
  const enrolled = useEnrolled(subjectId)
  const scores = useDetailScores(detail.id)
  const save = useSaveDetailScores(subjectId)
  const close = useCloseDetail(subjectId)
  const [q, setQ] = useState('')
  const [cells, setCells] = useState<Record<string, Cell>>({})
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const max = Number(detail.max_points)
  const students = useMemo(() => (enrolled.data ?? []).filter((s) => s.enrollment_active && s.active), [enrolled.data])

  useEffect(() => {
    if (!scores.data) return
    const m: Record<string, Cell> = {}
    for (const s of scores.data) m[s.student_id] = { points: s.points === null ? '' : String(s.points), status: s.status, feedback: s.feedback ?? '' }
    setCells(m)
    setTouched(new Set())
  }, [scores.data])

  const cell = (id: string): Cell => cells[id] ?? { points: '', status: 'none', feedback: '' }
  const set = (id: string, patch: Partial<Cell>) => {
    setCells((c) => ({ ...c, [id]: { ...cell(id), ...patch } }))
    setTouched((t) => new Set(t).add(id))
  }
  const list = students.filter((s) => !q || norm(`${s.last_names} ${s.first_names} ${s.university_code}`).includes(norm(q)))
  const graded = students.filter((s) => cell(s.id).status !== 'none').length
  const disabled = detail.closed

  async function onSave() {
    const rows: ScoreInput[] = []
    for (const id of touched) {
      const c = cell(id)
      if (c.status === 'none' || (c.status === 'graded' && c.points.trim() === '')) {
        if (scores.data?.some((s) => s.student_id === id)) rows.push({ student_id: id, status: 'clear' })
        continue
      }
      if (c.status === 'graded') {
        const p = Number(c.points.replace(',', '.'))
        if (!Number.isFinite(p) || p < 0 || p > max) {
          const st = students.find((s) => s.id === id)
          return toast.error('Nota fuera de rango', `${st?.last_names ?? ''}: debe estar entre 0 y ${fmt(max)}.`)
        }
        rows.push({ student_id: id, status: 'graded', points: p, feedback: c.feedback || null })
      } else rows.push({ student_id: id, status: c.status, feedback: c.feedback || null })
    }
    if (!rows.length) return onClose()
    try {
      await save.mutateAsync({ detailId: detail.id, rows })
      toast.success('Notas guardadas', `${rows.length} ${rows.length === 1 ? 'cambio' : 'cambios'} en «${detail.title}».`)
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Registrar avance"
      subtitle={`${detail.title} · ${item.category} · ${TERM_NAME(item.term)}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-soft">
            Calificados <strong className="text-ink">{graded}</strong> / {students.length}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            {!disabled && (
              <Button variant="success" onClick={() => void onSave()} disabled={save.isPending}>
                <Save className="size-5" /> Guardar notas
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-uap-blue/8 p-3 text-sm sm:grid-cols-3">
          <p>
            <span className="text-ink-soft">Puntaje máximo:</span> <strong>{fmt(max)}</strong>
          </p>
          <p>
            <span className="text-ink-soft">Fecha límite:</span>{' '}
            <strong>{detail.due_at ? new Date(detail.due_at).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</strong>
          </p>
          <p>
            <span className="text-ink-soft">El rubro vale:</span> <strong>{fmt(Number(item.weight))} pts</strong>
          </p>
        </div>

        {disabled && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-uap-blue/30 bg-uap-blue/5 p-3 text-sm">
            <p className="flex items-center gap-2">
              <Lock className="size-4" /> La revisión está <strong>finalizada</strong>: las notas no se pueden cambiar.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                close.mutate(
                  { detailId: detail.id, closed: false },
                  { onSuccess: () => toast.success('Revisión habilitada', 'Vuelve a abrir «Calificar» para editar.'), onError: (e) => toast.error('No se pudo', (e as Error).message) },
                )
              }
            >
              Habilitar revisión
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por RU o nombre…"
              className="h-11 w-full rounded-2xl border-2 border-line bg-surface-2 pl-9 pr-3 outline-none focus:border-uap-blue"
            />
          </div>
          {!disabled && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => students.forEach((s) => cell(s.id).status === 'none' && set(s.id, { status: 'graded', points: String(max) }))}
              title="Pone el puntaje máximo a quienes todavía no tienen nota"
            >
              Máx. a los que faltan
            </Button>
          )}
        </div>

        <ul className="flex max-h-[55vh] flex-col divide-y divide-line overflow-y-auto rounded-2xl border border-line">
          {list.map((s) => {
            const c = cell(s.id)
            return (
              <li key={s.id} className={cn('flex flex-wrap items-center gap-2 px-3 py-2', touched.has(s.id) && 'bg-uap-gold/8')}>
                <div className="min-w-40 flex-1">
                  <p className="font-semibold leading-tight">
                    {s.last_names}, {s.first_names}
                  </p>
                  <p className="text-xs text-ink-soft">RU {s.university_code}</p>
                </div>
                <div className="flex items-center gap-1">
                  <input
                    inputMode="decimal"
                    disabled={disabled || c.status === 'excused'}
                    value={c.status === 'missing' ? '0' : c.status === 'excused' ? '' : c.points}
                    placeholder="–"
                    onChange={(e) => set(s.id, { points: e.target.value.replace(/[^0-9.,]/g, ''), status: e.target.value.trim() === '' ? 'none' : 'graded' })}
                    className="h-10 w-16 rounded-xl border-2 border-line bg-surface-2 text-center font-display text-base font-bold outline-none focus:border-uap-blue disabled:opacity-60"
                    aria-label={`Nota de ${s.last_names}`}
                  />
                  <span className="text-xs text-ink-soft">/ {fmt(max)}</span>
                </div>
                <div className="flex gap-1">
                  <Chip on={c.status === 'missing'} disabled={disabled} onClick={() => set(s.id, { status: c.status === 'missing' ? 'none' : 'missing', points: '' })} cls="bg-uap-red text-white">
                    <UserX className="size-3.5" /> No presentó
                  </Chip>
                  <Chip on={c.status === 'excused'} disabled={disabled} onClick={() => set(s.id, { status: c.status === 'excused' ? 'none' : 'excused', points: '' })} cls="bg-[#0f766e] text-white">
                    <ShieldCheck className="size-3.5" /> Justificado
                  </Chip>
                </div>
              </li>
            )
          })}
          {!list.length && <li className="p-6 text-center text-sm text-ink-soft">{students.length ? 'Nadie coincide con la búsqueda.' : 'No hay estudiantes inscritos.'}</li>}
        </ul>
      </div>
    </Modal>
  )
}

function Chip({ on, disabled, onClick, cls, children }: { on: boolean; disabled?: boolean; onClick: () => void; cls: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={on}
      className={cn('flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-50', on ? cls : 'bg-ink/6 text-ink-soft hover:bg-ink/10')}
    >
      {children}
    </button>
  )
}
