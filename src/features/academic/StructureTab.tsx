import {
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  Inbox,
  Share2,
  ClipboardCheck,
  Copy,
  Gamepad2,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { SolidCard } from '../../components/ui/Card'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Select, Skeleton, Textarea } from '../../components/ui/Field'
import { whatsappUrl } from '../../lib/api/communication'
import { portalUrl } from '../../lib/api/portal'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useGradebook } from '../../lib/api/reports'
import {
  KIND_LABEL,
  LATE_LABEL,
  TERM_NAME,
  classDates,
  rubricMax,
  useCloseDetail,
  useDeleteDetail,
  usePublishDetails,
  useRubrics,
  useSaveDetail,
  useSaveTerms,
  useStructure,
  type Detail,
  type LatePolicy,
  type StructureItem,
  type Term,
} from '../../lib/api/structure'
import { cn } from '../../lib/cn'
import { CopyStructureModal } from './CopyStructureModal'
import { DetailGradeModal } from './DetailGradeModal'

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-BO')
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Sin fecha límite'

const KIND_CLS = {
  activity: 'bg-uap-blue/10 text-uap-blue dark:text-game-electric',
  attendance: 'bg-[#0f766e]/12 text-[#0f766e] dark:text-game-turquesa',
  extra: 'bg-uap-gold/20 text-[#8a6416] dark:text-uap-gold-300',
} as const

/**
 * Estructura de la asignatura (lo que antes estaba en el sistema de calificaciones):
 * Parcial (fechas) → Rubro (tipo y puntos) → Detalles (puntaje máximo, fecha límite, revisión) → notas por estudiante.
 * Las actividades de YaguarQuiz vinculadas a un rubro cuentan junto con sus detalles.
 */
export function StructureTab({
  subjectId,
  onOpenTab,
  share,
}: {
  subjectId: string
  onOpenTab?: (tab: 'libreta' | 'plan' | 'horario') => void
  /** para compartir una tarea por WhatsApp: «SIGLA paralelo» y código del aula */
  share?: { label: string; portalCode: string | null }
}) {
  const st = useStructure(subjectId)
  const gb = useGradebook(subjectId)
  const [copy, setCopy] = useState(false)
  const [editDetail, setEditDetail] = useState<{ item: StructureItem; detail?: Detail } | null>(null)
  const [grade, setGrade] = useState<{ item: StructureItem; detail: Detail } | null>(null)

  const scoredCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of gb.data?.detail_scores ?? []) m.set(s.detail_id, (m.get(s.detail_id) ?? 0) + 1)
    return m
  }, [gb.data])
  const subCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of gb.data?.submissions ?? []) m.set(x.detail_id, (m.get(x.detail_id) ?? 0) + 1)
    return m
  }, [gb.data])
  const sessionsOf = (itemId: string) => (gb.data?.sessions ?? []).filter((s) => s.grading_item_id === itemId)
  const publish = usePublishDetails(subjectId)
  const toast = useToast()
  const setPublished = (ids: string[], published: boolean) =>
    publish.mutate(
      { ids, published },
      {
        onSuccess: (n) =>
          toast.success(published ? 'Notas publicadas' : 'Notas ocultas', published ? `${n} ${n === 1 ? 'detalle' : 'detalles'}: los estudiantes ya ven sus notas en Mi aula.` : 'Los estudiantes ya no ven esas notas.'),
        onError: (e) => toast.error('No se pudo cambiar', (e as Error).message),
      },
    )

  if (st.isLoading) return <Skeleton className="h-96" />
  const s = st.data
  if (!s || !s.planId)
    return (
      <EmptyState
        icon={<ClipboardCheck className="size-8" />}
        title="Esta asignatura todavía no tiene estructura"
        text="Copia la estructura de otra asignatura en un clic, o arma el plan de calificación en la pestaña «Plan de calificación»."
        action={
          <Button onClick={() => setCopy(true)}>
            <Copy className="size-5" /> Copiar de otra asignatura
          </Button>
        }
      />
    )

  const termNums = [...new Set(s.items.map((i) => i.term))].sort((a, b) => a - b)
  const enrolledCount = gb.data?.students.length ?? 0

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-soft">
          Cada parcial tiene sus rubros y cada rubro sus <strong>detalles</strong> (prácticas, ejercicios, investigaciones…). La nota del rubro es el
          promedio de sus detalles y de las actividades de YaguarQuiz vinculadas, convertido a sus puntos.
        </p>
        <Button variant="secondary" size="sm" onClick={() => setCopy(true)}>
          <Copy className="size-4" /> Copiar estructura de otra asignatura
        </Button>
      </div>

      <TermsEditor key={JSON.stringify(s.terms)} subjectId={subjectId} termNums={termNums} terms={s.terms} schedule={s.schedule} events={s.events} />

      {termNums.map((t) => {
        const items = s.items.filter((i) => i.term === t)
        const max = items.filter((i) => i.kind !== 'extra').reduce((a, i) => a + Number(i.weight), 0)
        const extra = items.filter((i) => i.kind === 'extra').reduce((a, i) => a + Number(i.weight), 0)
        const name = s.terms.find((x) => x.term === t)?.name || TERM_NAME(t)
        const unpublished = items.flatMap((i) => i.grading_details.filter((d) => !d.published).map((d) => d.id))
        return (
          <SolidCard key={t} className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-uap-blue px-5 py-3 text-white dark:bg-uap-blue-700">
              <h3 className="font-display text-lg font-black uppercase tracking-wide">{name}</h3>
              <div className="flex flex-wrap items-center gap-3">
                {unpublished.length > 0 && (
                  <button
                    onClick={() => setPublished(unpublished, true)}
                    className="flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-xs font-semibold hover:bg-white/25"
                    title="Los estudiantes verán en Mi aula las notas de todos los detalles de este parcial"
                  >
                    <Eye className="size-3.5" /> Publicar notas del parcial ({unpublished.length})
                  </button>
                )}
                <p className="text-sm font-semibold">
                  {fmt(max)} pts{extra > 0 && <span className="ml-1 rounded-lg bg-uap-gold px-2 py-0.5 text-uap-blue-900">+{fmt(extra)} extra</span>}
                </p>
              </div>
            </div>
            <div className="divide-y divide-line">
              {items.map((it) => {
                const linked = sessionsOf(it.id)
                return (
                  <div key={it.id} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-display text-base font-bold uppercase">{it.category}</h4>
                        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', KIND_CLS[it.kind])}>{KIND_LABEL[it.kind]}</span>
                        <span className="rounded-full bg-ink/8 px-2.5 py-0.5 text-xs font-bold text-ink-soft">Nota máx. {fmt(Number(it.weight))}</span>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => setEditDetail({ item: it })}>
                        <Plus className="size-4" /> Detalle
                      </Button>
                    </div>

                    {linked.length > 0 && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-uap-green dark:text-game-selva">
                        <Gamepad2 className="size-4" /> {linked.length} {linked.length === 1 ? 'actividad' : 'actividades'} de YaguarQuiz vinculadas (se califican solas)
                      </p>
                    )}

                    {it.grading_details.length === 0 && linked.length === 0 && (
                      <p className="mt-2 text-sm text-ink-soft">
                        {it.kind === 'attendance'
                          ? 'Se calcula con la asistencia (o pon una nota directa en la libreta).'
                          : 'Sin detalles todavía. Agrega uno o vincula actividades de YaguarQuiz al lanzarlas.'}
                      </p>
                    )}

                    <ul className="mt-3 flex flex-col gap-2">
                      {it.grading_details.map((d) => {
                        const n = scoredCount.get(d.id) ?? 0
                        return (
                          <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold">{d.title}</p>
                              <p className="text-xs text-ink-soft">
                                Puntaje máx. {fmt(Number(d.max_points))} · Límite: {fmtDate(d.due_at)} · Calificados {n}/{enrolledCount}
                                {d.allow_submission && (
                                  <span className="ml-1 inline-flex items-center gap-1 font-medium text-ink">
                                    · <Inbox className="size-3.5" /> {subCount.get(d.id) ?? 0} {(subCount.get(d.id) ?? 0) === 1 ? 'entrega' : 'entregas'}
                                  </span>
                                )}
                              </p>
                            </div>
                            {d.allow_submission && share && (
                              <a
                                href={whatsappUrl(
                                  `*${share.label} · Tarea: ${d.title}*${d.description ? `\n${d.description}` : ''}\n${d.due_at ? `Entrega hasta el ${fmtDate(d.due_at)}` : 'Sin fecha límite'} · vale ${fmt(Number(d.max_points))} pts${share.portalCode ? `\nEntrégala en Mi aula: ${portalUrl(share.portalCode)}` : ''}`,
                                )}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="rounded-full p-1.5 text-ink-soft hover:bg-ink/8 hover:text-uap-green"
                                title="Compartir la tarea por WhatsApp"
                                aria-label={`Compartir «${d.title}» por WhatsApp`}
                              >
                                <Share2 className="size-4" />
                              </a>
                            )}
                            <button
                              onClick={() => setPublished([d.id], !d.published)}
                              className={cn(
                                'flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold',
                                d.published ? 'bg-uap-green/12 text-uap-green dark:text-game-selva' : 'bg-ink/8 text-ink-soft hover:bg-ink/12',
                              )}
                              title={d.published ? 'Los estudiantes ven estas notas. Clic para ocultarlas.' : 'Los estudiantes todavía no ven estas notas. Clic para publicarlas.'}
                            >
                              {d.published ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                              {d.published ? 'Publicada' : 'Sin publicar'}
                            </button>
                            <span
                              className={cn(
                                'flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold',
                                d.closed ? 'bg-uap-blue/10 text-uap-blue dark:text-game-electric' : 'bg-uap-green/12 text-uap-green dark:text-game-selva',
                              )}
                            >
                              {d.closed ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                              {d.closed ? 'Revisión finalizada' : 'Revisión abierta'}
                            </span>
                            <div className="flex gap-1">
                              <Button size="sm" onClick={() => setGrade({ item: it, detail: d })}>
                                <ClipboardCheck className="size-4" /> Calificar
                              </Button>
                              <button
                                onClick={() => setEditDetail({ item: it, detail: d })}
                                className="grid size-10 place-items-center rounded-xl text-ink-soft hover:bg-ink/5 hover:text-ink"
                                aria-label={`Editar ${d.title}`}
                              >
                                <Pencil className="size-4" />
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
            </div>
          </SolidCard>
        )
      })}

      <p className="text-center text-sm text-ink-soft">
        ¿Cambiar los puntos o agregar un rubro? Ve a{' '}
        <button onClick={() => onOpenTab?.('plan')} className="font-semibold text-uap-green">
          Plan de calificación
        </button>
        . Las notas de todos los rubros se ven juntas en la{' '}
        <button onClick={() => onOpenTab?.('libreta')} className="font-semibold text-uap-green">
          Libreta de notas
        </button>
        .
      </p>

      {editDetail && <DetailModal subjectId={subjectId} item={editDetail.item} detail={editDetail.detail} onClose={() => setEditDetail(null)} />}
      {grade && <DetailGradeModal subjectId={subjectId} item={grade.item} detail={grade.detail} onClose={() => setGrade(null)} />}
      <CopyStructureModal open={copy} onClose={() => setCopy(false)} subjectId={subjectId} />
    </div>
  )
}

/** Nombres y fechas de cada parcial, con cuántas clases tiene según el horario y los feriados. */
function TermsEditor({
  subjectId,
  termNums,
  terms,
  schedule,
  events,
}: {
  subjectId: string
  termNums: number[]
  terms: Term[]
  schedule: Parameters<typeof classDates>[0]
  events: Parameters<typeof classDates>[1]
}) {
  const toast = useToast()
  const save = useSaveTerms(subjectId)
  const [rows, setRows] = useState<Term[]>(() =>
    termNums.map((t) => terms.find((x) => x.term === t) ?? { term: t, name: null, starts_on: null, ends_on: null }),
  )
  const [dirty, setDirty] = useState(false)
  const set = (t: number, patch: Partial<Term>) => {
    setRows((rs) => rs.map((r) => (r.term === t ? { ...r, ...patch } : r)))
    setDirty(true)
  }
  async function onSave() {
    for (const r of rows) if (r.starts_on && r.ends_on && r.ends_on < r.starts_on) return toast.error(`${TERM_NAME(r.term)}: la fecha final es antes que la inicial`)
    try {
      await save.mutateAsync(rows)
      setDirty(false)
      toast.success('Parciales guardados')
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  return (
    <SolidCard>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold">
          <CalendarDays className="size-5 text-uap-gold" /> Parciales y fechas
        </h3>
        <Button size="sm" variant="success" disabled={!dirty || save.isPending} onClick={() => void onSave()}>
          <Save className="size-4" /> {dirty ? 'Guardar fechas' : 'Guardado ✓'}
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {rows.map((r) => {
          const classes = r.starts_on && r.ends_on ? classDates(schedule, events, r.starts_on, r.ends_on) : []
          const real = classes.filter((c) => !c.cancelled).length
          return (
            <div key={r.term} className="rounded-2xl border border-line bg-surface-2 p-3">
              <input
                value={r.name ?? ''}
                placeholder={TERM_NAME(r.term)}
                onChange={(e) => set(r.term, { name: e.target.value })}
                className="w-full bg-transparent font-display text-base font-bold uppercase outline-none placeholder:text-ink"
                aria-label={`Nombre del ${TERM_NAME(r.term)}`}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-xs font-semibold text-ink-soft">
                  Desde
                  <input
                    type="date"
                    value={r.starts_on ?? ''}
                    onChange={(e) => set(r.term, { starts_on: e.target.value || null })}
                    className="mt-1 h-10 w-full rounded-xl border-2 border-line bg-surface px-2 text-sm text-ink"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-soft">
                  Hasta
                  <input
                    type="date"
                    value={r.ends_on ?? ''}
                    onChange={(e) => set(r.term, { ends_on: e.target.value || null })}
                    className="mt-1 h-10 w-full rounded-xl border-2 border-line bg-surface px-2 text-sm text-ink"
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-ink-soft">
                {!r.starts_on || !r.ends_on
                  ? 'Pon las fechas para contar las clases.'
                  : !schedule.length
                    ? 'Registra el horario (pestaña «Horario») para contar las clases.'
                    : `${real} clases${classes.length > real ? ` · ${classes.length - real} sin clase por feriado/evento` : ''}`}
              </p>
            </div>
          )
        })}
      </div>
    </SolidCard>
  )
}

/** Crear o editar un detalle de un rubro. */
function DetailModal({ subjectId, item, detail, onClose }: { subjectId: string; item: StructureItem; detail?: Detail; onClose: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const save = useSaveDetail(subjectId)
  const del = useDeleteDetail(subjectId)
  const close = useCloseDetail(subjectId)
  const [title, setTitle] = useState(detail?.title ?? '')
  const [desc, setDesc] = useState(detail?.description ?? '')
  const [max, setMax] = useState(String(detail?.max_points ?? item.weight))
  const toLocal = (iso: string | null | undefined) => {
    if (!iso) return ''
    const d = new Date(iso)
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
  }
  const [due, setDue] = useState(toLocal(detail?.due_at))
  const [allowSub, setAllowSub] = useState(detail?.allow_submission ?? false)
  const [policy, setPolicy] = useState<LatePolicy>(detail?.late_policy ?? 'accept')
  const [penalty, setPenalty] = useState(String(detail?.late_penalty ?? 10))
  const [rubricId, setRubricId] = useState(detail?.rubric_id ?? '')
  const rubrics = useRubrics()

  async function onSave() {
    const m = Number(max.replace(',', '.'))
    if (!title.trim()) return toast.error('Ponle un título al detalle')
    if (!(m > 0)) return toast.error('El puntaje máximo debe ser mayor que 0')
    try {
      await save.mutateAsync({
        id: detail?.id,
        item_id: item.id,
        title,
        description: desc,
        max_points: m,
        due_at: due ? new Date(due).toISOString() : null,
        allow_submission: allowSub,
        late_policy: policy,
        late_penalty: Math.min(100, Math.max(0, Number(penalty.replace(',', '.')) || 0)),
        rubric_id: rubricId || null,
        ...(detail ? {} : { sort_order: item.grading_details.length + 1 }),
      })
      toast.success(detail ? 'Detalle actualizado' : 'Detalle creado')
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  async function onDelete() {
    if (!detail) return
    const ok = await confirm({
      title: `¿Eliminar «${detail.title}»?`,
      message: 'Se borran también las notas de los estudiantes en este detalle (quedan en el historial de cambios). No se puede deshacer.',
      confirmText: 'Eliminar detalle',
      danger: true,
    })
    if (!ok) return
    try {
      await del.mutateAsync(detail.id)
      toast.success('Detalle eliminado')
      onClose()
    } catch (e) {
      toast.error('No se pudo eliminar', (e as Error).message)
    }
  }
  async function toggleReview() {
    if (!detail) return
    if (!detail.closed) {
      const ok = await confirm({
        title: 'Finalizar la revisión',
        message: 'Quien no tenga nota quedará como «No presentó» (0) y ya no se podrán cambiar las notas hasta que la habilites de nuevo.',
        confirmText: 'Finalizar revisión',
      })
      if (!ok) return
    }
    try {
      const n = await close.mutateAsync({ detailId: detail.id, closed: !detail.closed })
      toast.success(detail.closed ? 'Revisión habilitada' : 'Revisión finalizada', !detail.closed && n ? `${n} sin nota quedaron como «No presentó».` : undefined)
      onClose()
    } catch (e) {
      toast.error('No se pudo cambiar', (e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={detail ? 'Editar detalle' : 'Nuevo detalle'}
      subtitle={`${item.category} · ${TERM_NAME(item.term)}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {detail ? (
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => void onDelete()} className="!text-uap-red">
                <Trash2 className="size-4" /> Eliminar
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void toggleReview()}>
                {detail.closed ? <LockOpen className="size-4" /> : <CheckCircle2 className="size-4" />}
                {detail.closed ? 'Habilitar revisión' : 'Finalizar revisión'}
              </Button>
            </div>
          ) : (
            <span />
          )}
          <Button variant="success" onClick={() => void onSave()} disabled={save.isPending}>
            <Save className="size-5" /> Guardar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Prác. 1 — WhatsApp Business para mi negocio" autoFocus />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Puntaje máximo"
            inputMode="decimal"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/[^0-9.,]/g, ''))}
            hint={`El rubro vale ${fmt(Number(item.weight))} pts; el detalle se convierte a ese valor.`}
          />
          <Input label="Fecha y hora límite" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} hint="Al pasar la fecha, quien no tenga nota cuenta 0." />
        </div>
        <Textarea label="Indicaciones (opcional)" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Qué deben hacer y cómo se califica" />

        <label className="flex items-start gap-3 rounded-lg border border-line p-3">
          <input type="checkbox" checked={allowSub} onChange={(e) => setAllowSub(e.target.checked)} className="mt-0.5 size-4 accent-[#1F3864]" />
          <span className="text-sm">
            <span className="font-semibold">Los estudiantes entregan desde Mi aula</span>
            <span className="block text-ink-soft">Envían un enlace (Google Drive, YouTube, Canva…) y un comentario. Usted lo ve al calificar.</span>
          </span>
        </label>
        {allowSub && (
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Select label="Entregas fuera de plazo" value={policy} onChange={(e) => setPolicy(e.target.value as LatePolicy)}>
              {(Object.keys(LATE_LABEL) as LatePolicy[]).map((k) => (
                <option key={k} value={k}>
                  {LATE_LABEL[k]}
                </option>
              ))}
            </Select>
            {policy === 'penalty' && (
              <Input label="Descuento por día (%)" inputMode="decimal" value={penalty} onChange={(e) => setPenalty(e.target.value.replace(/[^0-9.,]/g, ''))} />
            )}
          </div>
        )}
        <Select
          label="Rúbrica (opcional)"
          value={rubricId}
          onChange={(e) => setRubricId(e.target.value)}
          hint={rubricId ? 'Al calificar elegirá el nivel de cada criterio y la nota se calcula sola.' : 'Créelas en Calificaciones → Rúbricas.'}
        >
          <option value="">Sin rúbrica</option>
          {(rubrics.data ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.title} ({fmt(rubricMax(r))} pts)
            </option>
          ))}
        </Select>
        {!detail && <p className="text-xs text-ink-soft">Las notas de un detalle nuevo quedan <strong>sin publicar</strong> hasta que usted decida publicarlas.</p>}
      </div>
    </Modal>
  )
}
