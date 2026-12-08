import { Download, ExternalLink, Eye, FileUp, Inbox, ListChecks, Lock, MessageSquare, Save, Search, ShieldCheck, UserX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useEnrolled } from '../../lib/api/academic'
import {
  TERM_NAME,
  rubricMax,
  rubricPoints,
  useCloseDetail,
  usePublishDetails,
  useDetailScores,
  useRubrics,
  useSaveDetailScores,
  useSubmissions,
  type Detail,
  type Rubric,
  type ScoreInput,
  type StructureItem,
} from '../../lib/api/structure'
import { cn } from '../../lib/cn'
import { buildWorkbook, downloadBlob, headerCell, readTable, titleCell } from '../../lib/excel'
import { lateDays } from '../../lib/gradebook'
import { parseScoreMatrix } from '../../lib/scoreImport'

type Status = 'graded' | 'missing' | 'excused' | 'none'
interface Cell {
  points: string
  status: Status
  feedback: string
  rubric: Record<string, number> | null
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-BO')
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const when = (iso: string) => new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * «Calificar»: nota de cada estudiante en un detalle, en puntos.
 * Muestra lo que entregó desde Mi aula (con su atraso), permite calificar con rúbrica, dejar un comentario,
 * importar las notas desde Excel y publicarlas para los estudiantes.
 */
export function DetailGradeModal({ subjectId, item, detail, onClose }: { subjectId: string; item: StructureItem; detail: Detail; onClose: () => void }) {
  const toast = useToast()
  const enrolled = useEnrolled(subjectId)
  const scores = useDetailScores(detail.id)
  const subs = useSubmissions(detail.allow_submission ? detail.id : null)
  const rubrics = useRubrics()
  const save = useSaveDetailScores(subjectId)
  const close = useCloseDetail(subjectId)
  const publish = usePublishDetails(subjectId)
  const [q, setQ] = useState('')
  const [onlySubs, setOnlySubs] = useState(false)
  const [cells, setCells] = useState<Record<string, Cell>>({})
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<{ id: string; what: 'rubric' | 'note' } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const max = Number(detail.max_points)
  const students = useMemo(() => (enrolled.data ?? []).filter((s) => s.enrollment_active && s.active), [enrolled.data])
  const rubric: Rubric | undefined = rubrics.data?.find((r) => r.id === detail.rubric_id)
  const subOf = useMemo(() => new Map((subs.data ?? []).map((s) => [s.student_id, s])), [subs.data])

  useEffect(() => {
    if (!scores.data) return
    const m: Record<string, Cell> = {}
    for (const s of scores.data) m[s.student_id] = { points: s.points === null ? '' : String(s.points), status: s.status, feedback: s.feedback ?? '', rubric: s.rubric }
    setCells(m)
    setTouched(new Set())
  }, [scores.data])

  const cell = (id: string): Cell => cells[id] ?? { points: '', status: 'none', feedback: '', rubric: null }
  const set = (id: string, patch: Partial<Cell>) => {
    setCells((c) => ({ ...c, [id]: { ...(c[id] ?? { points: '', status: 'none', feedback: '', rubric: null }), ...patch } }))
    setTouched((t) => new Set(t).add(id))
  }
  const pickLevel = (id: string, crit: number, level: number) => {
    if (!rubric) return
    const pick = { ...(cell(id).rubric ?? {}), [crit]: level }
    const rm = rubricMax(rubric) || 1
    const pts = Math.round((rubricPoints(rubric, pick) / rm) * max * 100) / 100
    set(id, { rubric: pick, points: String(pts), status: 'graded' })
  }
  const list = students.filter((s) => (!q || norm(`${s.last_names} ${s.first_names} ${s.university_code}`).includes(norm(q))) && (!onlySubs || subOf.has(s.id)))
  const graded = students.filter((s) => cell(s.id).status !== 'none').length
  const pendingSubs = (subs.data ?? []).filter((x) => cell(x.student_id).status === 'none').length
  const disabled = detail.closed

  function buildRows(): ScoreInput[] | null {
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
          toast.error('Nota fuera de rango', `${st?.last_names ?? ''}: debe estar entre 0 y ${fmt(max)}.`)
          return null
        }
        rows.push({ student_id: id, status: 'graded', points: p, feedback: c.feedback || null, ...(rubric ? { rubric: c.rubric } : {}) })
      } else rows.push({ student_id: id, status: c.status, feedback: c.feedback || null })
    }
    return rows
  }

  async function onSave(andPublish = false) {
    const rows = buildRows()
    if (!rows) return
    try {
      if (rows.length) await save.mutateAsync({ detailId: detail.id, rows })
      if (andPublish) await publish.mutateAsync({ ids: [detail.id], published: true })
      if (rows.length || andPublish)
        toast.success(
          andPublish ? 'Notas guardadas y publicadas' : 'Notas guardadas',
          andPublish ? 'Los estudiantes ya las ven en Mi aula.' : `${rows.length} ${rows.length === 1 ? 'cambio' : 'cambios'} en «${detail.title}».`,
        )
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }

  async function importFile(f: File) {
    try {
      const matrix = await readTable(f)
      const r = parseScoreMatrix(matrix, students.map((s) => ({ id: s.id, code: s.university_code })), max)
      if (!r.rows.length) return toast.error('No se encontraron notas', 'El archivo debe tener una columna «RU» y otra «Nota» (puede descargar la planilla).')
      for (const x of r.rows) set(x.student_id, { points: String(x.points), status: 'graded' })
      const extra = [r.unknown.length && `${r.unknown.length} RU no inscritos`, r.invalid.length && `${r.invalid.length} notas fuera de 0–${fmt(max)}`].filter(Boolean).join(' · ')
      toast.success(`${r.rows.length} notas cargadas`, `Revíselas y presione «Guardar».${extra ? ` Se omitieron: ${extra}.` : ''}`)
    } catch (e) {
      toast.error('No se pudo leer el archivo', (e as Error).message)
    }
  }

  async function downloadSheet() {
    const head = ['N°', 'RU', 'Apellidos y nombres', 'Nota'].map(headerCell)
    const body = students.map((s, i) => [i + 1, s.university_code, `${s.last_names}, ${s.first_names}`, cell(s.id).status === 'graded' ? Number(cell(s.id).points.replace(',', '.')) : null])
    const blob = await buildWorkbook([
      { sheet: 'Notas', data: [[titleCell(`${detail.title} · sobre ${fmt(max)}`)], head, ...body], columns: [{ width: 6 }, { width: 14 }, { width: 38 }, { width: 10 }] },
    ])
    downloadBlob(blob, `Notas ${detail.title}.xlsx`.replace(/[\\/:*?"<>|]/g, '-'))
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Calificar"
      subtitle={`${detail.title} · ${item.category} · ${TERM_NAME(item.term)}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-soft">
            Calificados <strong className="text-ink">{graded}</strong> / {students.length}
            {!detail.published && <span className="ml-2 text-xs">· sin publicar</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            {!disabled && (
              <Button variant={detail.published ? 'primary' : 'secondary'} onClick={() => void onSave()} disabled={save.isPending}>
                <Save className="size-4" /> Guardar
              </Button>
            )}
            {!disabled && !detail.published && (
              <Button onClick={() => void onSave(true)} disabled={save.isPending || publish.isPending} title="Guarda y deja que los estudiantes vean estas notas en Mi aula">
                <Eye className="size-4" /> Guardar y publicar
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-uap-blue/[0.06] p-3 text-sm sm:grid-cols-4">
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
          {detail.allow_submission && (
            <p>
              <span className="text-ink-soft">Entregas:</span> <strong>{subs.data?.length ?? 0}</strong>
              {pendingSubs > 0 && <span className="text-[#8a6416]"> ({pendingSubs} por calificar)</span>}
            </p>
          )}
        </div>
        {detail.allow_submission && detail.late_policy === 'penalty' && Number(detail.late_penalty) > 0 && (
          <p className="text-xs text-ink-soft">
            Entregas atrasadas: se descuenta {fmt(Number(detail.late_penalty))} % por cada día de atraso. Escriba la nota sin descuento; la libreta lo aplica sola.
          </p>
        )}

        {disabled && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-uap-blue/30 bg-uap-blue/5 p-3 text-sm">
            <p className="flex items-center gap-2">
              <Lock className="size-4" /> La revisión está <strong>finalizada</strong>: las notas no se pueden cambiar.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                close.mutate(
                  { detailId: detail.id, closed: false },
                  { onSuccess: () => toast.success('Revisión habilitada', 'Vuelva a abrir «Calificar» para editar.'), onError: (e) => toast.error('No se pudo', (e as Error).message) },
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
          {detail.allow_submission && (
            <Button size="sm" variant={onlySubs ? 'primary' : 'secondary'} onClick={() => setOnlySubs((v) => !v)} aria-pressed={onlySubs}>
              <Inbox className="size-4" /> Solo entregas
            </Button>
          )}
          {!disabled && (
            <>
              <Button size="sm" variant="secondary" onClick={() => file.current?.click()} title="Archivo con columnas RU y Nota">
                <FileUp className="size-4" /> Importar Excel
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => students.forEach((s) => cell(s.id).status === 'none' && set(s.id, { status: 'graded', points: String(max) }))}
                title="Pone el puntaje máximo a quienes todavía no tienen nota"
              >
                Máx. a los que faltan
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void downloadSheet()} title="Planilla con la lista del curso para llenar las notas">
                <Download className="size-4" /> Planilla
              </Button>
              <input
                ref={file}
                type="file"
                accept=".xlsx,.csv"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void importFile(f)
                }}
              />
            </>
          )}
        </div>

        <ul className="flex max-h-[55vh] flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {list.map((s) => {
            const c = cell(s.id)
            const sub = subOf.get(s.id)
            const late = sub ? lateDays(detail.due_at, sub.submitted_at) : 0
            const isOpen = open?.id === s.id
            return (
              <li key={s.id} className={cn('flex flex-col gap-2 px-3 py-2', touched.has(s.id) && 'bg-uap-gold/8')}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-40 flex-1">
                    <p className="font-semibold leading-tight">
                      {s.last_names}, {s.first_names}
                    </p>
                    <p className="text-xs text-ink-soft">
                      RU {s.university_code}
                      {sub && (
                        <>
                          {' · '}
                          {sub.link ? (
                            <a href={sub.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 font-semibold text-[#1F3864] underline dark:text-sky-300">
                              Ver entrega <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span title="El enlace se borró al cerrar la gestión">Entregó</span>
                          )}{' '}
                          {when(sub.submitted_at)}
                          {late > 0 && <span className="font-semibold text-[#8B1A1A] dark:text-red-300"> · {late} {late === 1 ? 'día' : 'días'} de atraso</span>}
                        </>
                      )}
                      {detail.allow_submission && !sub && <span> · sin entrega</span>}
                    </p>
                    {sub?.note && <p className="mt-0.5 text-xs italic text-ink-soft">«{sub.note}»</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      inputMode="decimal"
                      disabled={disabled || c.status === 'excused'}
                      value={c.status === 'missing' ? '0' : c.status === 'excused' ? '' : c.points}
                      placeholder="–"
                      onChange={(e) => set(s.id, { points: e.target.value.replace(/[^0-9.,]/g, ''), status: e.target.value.trim() === '' ? 'none' : 'graded' })}
                      className="tabular h-10 w-16 rounded-lg border border-line bg-surface-2 text-center text-base font-semibold outline-none focus:border-uap-blue disabled:opacity-60"
                      aria-label={`Nota de ${s.last_names}`}
                    />
                    <span className="text-xs text-ink-soft">/ {fmt(max)}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {rubric && (
                      <Chip on={isOpen && open?.what === 'rubric'} disabled={disabled} onClick={() => setOpen(isOpen && open?.what === 'rubric' ? null : { id: s.id, what: 'rubric' })} cls="bg-[#1F3864] text-white">
                        <ListChecks className="size-3.5" /> Rúbrica
                      </Chip>
                    )}
                    <Chip on={(isOpen && open?.what === 'note') || !!c.feedback} disabled={disabled} onClick={() => setOpen(isOpen && open?.what === 'note' ? null : { id: s.id, what: 'note' })} cls="bg-[#1F3864] text-white">
                      <MessageSquare className="size-3.5" /> Comentario
                    </Chip>
                    <Chip on={c.status === 'missing'} disabled={disabled} onClick={() => set(s.id, { status: c.status === 'missing' ? 'none' : 'missing', points: '' })} cls="bg-uap-red text-white">
                      <UserX className="size-3.5" /> No presentó
                    </Chip>
                    <Chip on={c.status === 'excused'} disabled={disabled} onClick={() => set(s.id, { status: c.status === 'excused' ? 'none' : 'excused', points: '' })} cls="bg-[#0f766e] text-white">
                      <ShieldCheck className="size-3.5" /> Justificado
                    </Chip>
                  </div>
                </div>
                {isOpen && open?.what === 'rubric' && rubric && (
                  <div className="flex flex-col gap-2 rounded-lg bg-ink/[0.03] p-2.5">
                    {rubric.criteria.map((cr, ci) => (
                      <div key={ci} className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="w-32 shrink-0 font-semibold">{cr.name}</span>
                        {cr.levels.map((lv, li) => (
                          <button
                            key={li}
                            type="button"
                            onClick={() => pickLevel(s.id, ci, li)}
                            aria-pressed={c.rubric?.[ci] === li}
                            className={cn('rounded-md border px-2 py-1', c.rubric?.[ci] === li ? 'border-[#1F3864] bg-[#1F3864] text-white' : 'border-line bg-surface-2 hover:border-ink/30')}
                            title={lv.description}
                          >
                            {lv.label} · {fmt(Number(lv.points))}
                          </button>
                        ))}
                      </div>
                    ))}
                    <p className="text-xs text-ink-soft">
                      {fmt(rubricPoints(rubric, c.rubric ?? {}))} de {fmt(rubricMax(rubric))} en la rúbrica → {c.points || '—'} de {fmt(max)} puntos.
                    </p>
                  </div>
                )}
                {isOpen && open?.what === 'note' && (
                  <textarea
                    value={c.feedback}
                    onChange={(e) => set(s.id, { feedback: e.target.value })}
                    rows={2}
                    maxLength={600}
                    placeholder="Comentario para el estudiante (lo ve en Mi aula cuando la nota está publicada)"
                    className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm"
                  />
                )}
              </li>
            )
          })}
          {!list.length && (
            <li className="p-6 text-center text-sm text-ink-soft">
              {onlySubs ? 'Todavía no hay entregas.' : students.length ? 'Nadie coincide con la búsqueda.' : 'No hay estudiantes inscritos.'}
            </li>
          )}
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
