import { CalendarCheck2, CalendarPlus, Check, ChevronDown, Clock3, FileCheck2, Plus, Save, Search, Trash2, X } from 'lucide-react'
import { motion } from 'framer-motion'
import { enqueueAttendance, isNetworkError } from '../../lib/offlineAttendance'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { SolidCard } from '../../components/ui/Card'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Select, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useEnrolled } from '../../lib/api/academic'
import {
  ATT_LABEL,
  LEAVE_KIND,
  useAttendanceClasses,
  useCreateLeave,
  useDecideLeave,
  useDeleteClass,
  useLeaves,
  useSaveAttendance,
  type AttClass,
  type AttStatus,
  type Leave,
  type LeaveKind,
} from '../../lib/api/attendance'
import { TERM_NAME, WEEKDAYS, classDates, useStructure } from '../../lib/api/structure'
import { cn } from '../../lib/cn'

const ST_CLS: Record<AttStatus, string> = {
  present: 'bg-uap-green text-white',
  absent: 'bg-uap-red text-white',
  late: 'bg-[#b45309] text-white',
  excused: 'bg-[#0f766e] text-white',
}
const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'short', day: '2-digit', month: 'short' })
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

interface Slot {
  date: string
  starts_at: string | null
  ends_at: string | null
  cancelled: string | null
  cls: AttClass | null
}

/** Asistencia: calendario de clases por parcial (sale del horario y los feriados), tomar lista y licencias. */
export function AttendanceTab({ subjectId, showLeaves = true }: { subjectId: string; showLeaves?: boolean }) {
  const st = useStructure(subjectId)
  const classes = useAttendanceClasses(subjectId)
  const enrolled = useEnrolled(subjectId)
  const leaves = useLeaves(subjectId)
  const [take, setTake] = useState<Slot | null>(null)
  const [extra, setExtra] = useState(false)
  const [openTerm, setOpenTerm] = useState<number | null>(null)
  const students = useMemo(() => (enrolled.data ?? []).filter((s) => s.enrollment_active && s.active), [enrolled.data])

  if (st.isLoading || classes.isLoading) return <Skeleton className="h-96" />
  const s = st.data!
  const terms = s.terms.filter((t) => t.starts_on && t.ends_on)
  const all = classes.data ?? []
  const pending = (leaves.data ?? []).filter((l) => l.status === 'pending').length

  const slotsOf = (from: string, to: string): Slot[] => {
    const planned = classDates(s.schedule, s.events, from, to).map((c) => ({
      date: c.date,
      starts_at: c.starts_at,
      ends_at: c.ends_at,
      cancelled: c.cancelled?.title ?? null,
      cls: all.find((x) => x.class_date === c.date && (x.starts_at ?? '') === c.starts_at) ?? null,
    }))
    // clases tomadas fuera del horario (recuperaciones, sábados extra…)
    const extras = all
      .filter((x) => x.class_date >= from && x.class_date <= to && !planned.some((p) => p.cls?.id === x.id))
      .map((x) => ({ date: x.class_date, starts_at: x.starts_at, ends_at: x.ends_at, cancelled: null, cls: x }))
    return [...planned, ...extras].sort((a, b) => a.date.localeCompare(b.date) || (a.starts_at ?? '').localeCompare(b.starts_at ?? ''))
  }
  const current = openTerm ?? terms.find((t) => today() >= t.starts_on! && today() <= t.ends_on!)?.term ?? terms.at(-1)?.term ?? null

  return (
    <div className="flex flex-col gap-5">
      {!s.schedule.length || !terms.length ? (
        <SolidCard className="flex items-start gap-3 bg-uap-gold/10">
          <Clock3 className="mt-0.5 size-5 shrink-0 text-[#8a6416]" />
          <p className="text-sm">
            Para armar el calendario de clases automáticamente, registra el <strong>horario</strong> (Ajustes del curso → Horario y feriados) y las{' '}
            <strong>fechas de cada parcial</strong> (Calificaciones → Estructura y rubros). Mientras tanto puedes tomar lista en cualquier fecha con «Clase extra».
          </p>
        </SolidCard>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button onClick={() => setTake({ date: today(), starts_at: s.schedule.find((x) => x.weekday === ((new Date().getDay() + 6) % 7) + 1)?.starts_at ?? null, ends_at: null, cancelled: null, cls: all.find((x) => x.class_date === today()) ?? null })}>
          <CalendarCheck2 className="size-5" /> Tomar lista de hoy
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setExtra(true)}>
          <CalendarPlus className="size-4" /> Clase extra
        </Button>
      </div>

      {terms.map((t) => {
        const slots = slotsOf(t.starts_on!, t.ends_on!)
        const held = slots.filter((x) => x.cls)
        const open = current === t.term
        return (
          <SolidCard key={t.term} className="overflow-hidden p-0">
            <button onClick={() => setOpenTerm(open ? -1 : t.term)} className="flex w-full items-center justify-between gap-2 bg-uap-blue px-5 py-3 text-left text-white dark:bg-uap-blue-700">
              <span>
                <span className="font-display text-lg font-black uppercase">{t.name || TERM_NAME(t.term)}</span>
                <span className="block text-xs opacity-80">
                  {fmtDay(t.starts_on!)} → {fmtDay(t.ends_on!)} · {held.length} de {slots.filter((x) => !x.cancelled).length} clases tomadas
                </span>
              </span>
              <ChevronDown className={cn('size-5 transition-transform', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {slots.map((x) => {
                  const recs = x.cls?.attendance_records ?? []
                  const pres = recs.filter((r) => r.status !== 'absent').length
                  const future = x.date > today()
                  return (
                    <button
                      key={`${x.date}${x.starts_at}`}
                      disabled={!!x.cancelled}
                      onClick={() => setTake(x)}
                      className={cn(
                        'flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors',
                        x.cancelled
                          ? 'border-[#E07A1F]/40 bg-[#E07A1F]/8 opacity-80'
                          : x.cls
                            ? 'border-uap-green/40 bg-uap-green/8 hover:bg-uap-green/15'
                            : future
                              ? 'border-line bg-surface-2 opacity-70 hover:opacity-100'
                              : 'border-uap-red/30 bg-uap-red/5 hover:bg-uap-red/10',
                      )}
                    >
                      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', x.cls ? 'bg-uap-green text-white' : x.cancelled ? 'bg-[#E07A1F] text-white' : 'bg-ink/10 text-ink-soft')}>
                        {x.cls ? <Check className="size-5" /> : x.cancelled ? <X className="size-5" /> : <Clock3 className="size-5" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold capitalize">{fmtDay(x.date)}</span>
                        <span className="block truncate text-xs text-ink-soft">
                          {x.cancelled
                            ? `Sin clase · ${x.cancelled}`
                            : x.cls
                              ? `${x.starts_at ?? ''}${x.ends_at ? `–${x.ends_at}` : ''} · ${pres}/${recs.length} presentes`
                              : `${x.starts_at ?? ''}${x.ends_at ? `–${x.ends_at}` : ''} · ${future ? 'próxima' : 'sin tomar'}`}
                        </span>
                      </span>
                    </button>
                  )
                })}
                {!slots.length && <p className="col-span-full p-4 text-center text-sm text-ink-soft">No hay clases en estas fechas según el horario.</p>}
              </div>
            )}
          </SolidCard>
        )
      })}

      {!terms.length && !all.length && (
        <EmptyState icon={<CalendarCheck2 className="size-8" />} title="Todavía no hay clases registradas" text="Toma lista de hoy o agrega una clase extra." />
      )}

      {showLeaves && <LeavesCard subjectId={subjectId} leaves={leaves.data ?? []} students={students} pending={pending} />}

      {take && <TakeModal subjectId={subjectId} slot={take} students={students} leaves={leaves.data ?? []} onClose={() => setTake(null)} />}
      {extra && <ExtraModal onClose={() => setExtra(false)} onPick={(date, starts, ends) => { setExtra(false); setTake({ date, starts_at: starts || null, ends_at: ends || null, cancelled: null, cls: all.find((x) => x.class_date === date && (x.starts_at ?? '') === (starts || '')) ?? null }) }} />}
    </div>
  )
}

/** Licencias del curso (pantalla propia en el menú «Curso»). */
export function LeavesTab({ subjectId }: { subjectId: string }) {
  const enrolled = useEnrolled(subjectId)
  const leaves = useLeaves(subjectId)
  const students = useMemo(() => (enrolled.data ?? []).filter((s) => s.enrollment_active && s.active), [enrolled.data])
  if (leaves.isLoading) return <Skeleton className="h-64" />
  const pending = (leaves.data ?? []).filter((l) => l.status === 'pending').length
  return <LeavesCard subjectId={subjectId} leaves={leaves.data ?? []} students={students} pending={pending} />
}

function TakeModal({
  subjectId,
  slot,
  students,
  leaves,
  onClose,
}: {
  subjectId: string
  slot: Slot
  students: { id: string; university_code: string; last_names: string; first_names: string }[]
  leaves: Leave[]
  onClose: () => void
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const save = useSaveAttendance(subjectId)
  const del = useDeleteClass(subjectId)
  const onLeave = (sid: string) => leaves.some((l) => l.student_id === sid && l.status === 'approved' && slot.date >= l.starts_on && slot.date <= (l.ends_on ?? l.starts_on))
  const [map, setMap] = useState<Record<string, AttStatus>>(() => {
    const m: Record<string, AttStatus> = {}
    for (const s of students) m[s.id] = slot.cls?.attendance_records.find((r) => r.student_id === s.id)?.status ?? (onLeave(s.id) ? 'excused' : 'present')
    return m
  })
  const [q, setQ] = useState('')
  const [topic, setTopic] = useState(slot.cls?.topic ?? '')
  const counts = Object.values(map).reduce((a, s) => ({ ...a, [s]: (a[s] ?? 0) + 1 }), {} as Record<string, number>)
  const list = students.filter((s) => !q || norm(`${s.last_names} ${s.first_names} ${s.university_code}`).includes(norm(q)))
  const cycle: AttStatus[] = ['present', 'absent', 'late', 'excused']

  async function onSave() {
    try {
      await save.mutateAsync({ date: slot.date, starts: slot.starts_at, ends: slot.ends_at, topic, rows: students.map((s) => ({ student_id: s.id, status: map[s.id] })) })
      toast.success('Asistencia guardada', `${counts.present ?? 0} presentes · ${counts.absent ?? 0} faltas.`)
      onClose()
    } catch (e) {
      if (isNetworkError(e)) {
        enqueueAttendance({
          subjectId,
          label: slot.date,
          date: slot.date,
          starts: slot.starts_at,
          ends: slot.ends_at,
          topic: topic || null,
          rows: students.map((s) => ({ student_id: s.id, status: map[s.id] })),
        })
        toast.success('Guardada sin internet', 'La lista quedó en este dispositivo y se enviará sola cuando vuelva la conexión.')
        onClose()
      } else toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  async function onDelete() {
    if (!slot.cls) return
    if (!(await confirm({ title: '¿Borrar la lista de esta clase?', message: 'La clase deja de contar para la asistencia del parcial.', confirmText: 'Borrar', danger: true }))) return
    try {
      await del.mutateAsync(slot.cls.id)
      toast.success('Lista borrada')
      onClose()
    } catch (e) {
      toast.error('No se pudo borrar', (e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Registrar asistencia"
      subtitle={`${WEEKDAYS[((new Date(`${slot.date}T12:00:00`).getDay() + 6) % 7) + 1]} ${fmtDay(slot.date)}${slot.starts_at ? ` · ${slot.starts_at}${slot.ends_at ? `–${slot.ends_at}` : ''}` : ''}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {slot.cls ? (
            <Button variant="ghost" size="sm" className="!text-uap-red" onClick={() => void onDelete()}>
              <Trash2 className="size-4" /> Borrar lista
            </Button>
          ) : (
            <span />
          )}
          <Button variant="success" onClick={() => void onSave()} disabled={save.isPending || !students.length}>
            <Save className="size-5" /> Guardar asistencia
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {cycle.map((k) => (
            <span key={k} className={cn('rounded-full px-3 py-1', ST_CLS[k])}>
              {ATT_LABEL[k]}: {counts[k] ?? 0}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por RU o nombre…" className="h-11 w-full rounded-2xl border-2 border-line bg-surface-2 pl-9 pr-3 outline-none focus:border-uap-blue" />
          </div>
          <Button size="sm" variant="secondary" onClick={() => setMap(Object.fromEntries(students.map((s) => [s.id, onLeave(s.id) ? 'excused' : 'present'])))}>
            Todos presentes
          </Button>
        </div>
        <ul className="flex max-h-[50vh] flex-col divide-y divide-line overflow-y-auto rounded-2xl border border-line">
          {list.map((s) => (
            <li key={s.id} className="relative overflow-hidden">
              {/* deslizar: a la izquierda = falta · a la derecha = presente */}
              <div aria-hidden className="absolute inset-0 flex items-center justify-between px-4 text-xs font-bold text-white">
                <span className="rounded bg-uap-green px-2 py-1">Presente</span>
                <span className="rounded bg-uap-red px-2 py-1">Falta</span>
              </div>
              <motion.div
                drag="x"
                dragDirectionLock
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.45}
                dragSnapToOrigin
                onDragEnd={(_, info) => {
                  if (info.offset.x < -70) setMap((m) => ({ ...m, [s.id]: 'absent' }))
                  else if (info.offset.x > 70) setMap((m) => ({ ...m, [s.id]: 'present' }))
                }}
                className="relative flex touch-pan-y items-center gap-2 bg-surface-2 px-3 py-2"
              >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold leading-tight">
                  {s.last_names}, {s.first_names}
                </p>
                <p className="text-xs text-ink-soft">RU {s.university_code}{onLeave(s.id) ? ' · con licencia' : ''}</p>
              </div>
              <div className="flex gap-1">
                {cycle.map((k) => (
                  <button
                    key={k}
                    onClick={() => setMap((m) => ({ ...m, [s.id]: k }))}
                    aria-pressed={map[s.id] === k}
                    className={cn('rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors', map[s.id] === k ? ST_CLS[k] : 'bg-ink/6 text-ink-soft hover:bg-ink/10')}
                  >
                    {k === 'present' ? 'P' : k === 'absent' ? 'F' : k === 'late' ? 'A' : 'L'}
                    <span className="sr-only"> {ATT_LABEL[k]}</span>
                  </button>
                ))}
              </div>
              </motion.div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-soft">P = presente · F = falta · A = atraso (cuenta como asistencia) · L = licencia (esa clase no cuenta). En el celular puede deslizar a la izquierda para «Falta» y a la derecha para «Presente».</p>
        <Input label="Tema de la clase (opcional)" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ej. Email marketing y copywriting" />
      </div>
    </Modal>
  )
}

function ExtraModal({ onClose, onPick }: { onClose: () => void; onPick: (date: string, starts: string, ends: string) => void }) {
  const [date, setDate] = useState(today())
  const [starts, setStarts] = useState('')
  const [ends, setEnds] = useState('')
  return (
    <Modal open onClose={onClose} title="Clase extra" subtitle="Recuperación, clase adicional o una fecha fuera del horario" size="sm" footer={<Button onClick={() => onPick(date, starts, ends)} disabled={!date}>Tomar lista</Button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label="Desde" type="time" value={starts} onChange={(e) => setStarts(e.target.value)} />
        <Input label="Hasta" type="time" value={ends} onChange={(e) => setEnds(e.target.value)} />
      </div>
    </Modal>
  )
}

function LeavesCard({ subjectId, leaves, students, pending }: { subjectId: string; leaves: Leave[]; students: { id: string; university_code: string; last_names: string; first_names: string }[]; pending: number }) {
  const toast = useToast()
  const decide = useDecideLeave(subjectId)
  const create = useCreateLeave(subjectId)
  const [filter, setFilter] = useState<'all' | Leave['status']>('all')
  const [form, setForm] = useState<null | { student_id: string; starts_on: string; ends_on: string; kind: LeaveKind; reason: string }>(null)
  const shown = leaves.filter((l) => filter === 'all' || l.status === filter)

  async function act(l: Leave, status: Leave['status']) {
    try {
      const n = await decide.mutateAsync({ id: l.id, status })
      toast.success(status === 'approved' ? 'Licencia validada' : status === 'rejected' ? 'Licencia rechazada' : 'Licencia pendiente', n ? `${n} ${n === 1 ? 'falta cambió' : 'faltas cambiaron'} en la asistencia.` : undefined)
    } catch (e) {
      toast.error('No se pudo', (e as Error).message)
    }
  }
  async function add() {
    if (!form) return
    if (!form.student_id || !form.starts_on || form.reason.trim().length < 3) return toast.error('Completa estudiante, fecha y motivo')
    try {
      await create.mutateAsync({ ...form, ends_on: form.ends_on || null, approve: true })
      toast.success('Licencia registrada y validada')
      setForm(null)
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }

  return (
    <SolidCard>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold">
          <FileCheck2 className="size-5 text-[#0f766e]" /> Licencias
          {pending > 0 && <span className="rounded-full bg-uap-red px-2 py-0.5 text-xs text-white">{pending} por validar</span>}
        </h3>
        <div className="flex flex-wrap gap-1">
          {(['all', 'pending', 'approved', 'rejected'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn('rounded-full px-3 py-1 text-xs font-bold', filter === f ? 'bg-uap-blue text-white' : 'bg-ink/6 text-ink-soft')}>
              {{ all: 'Todas', pending: 'Pendientes', approved: 'Validadas', rejected: 'Rechazadas' }[f]}
            </button>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setForm({ student_id: '', starts_on: today(), ends_on: '', kind: 'salud', reason: '' })}>
            <Plus className="size-4" /> Registrar
          </Button>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {shown.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {l.students ? `${l.students.last_names}, ${l.students.first_names}` : '—'} <span className="text-xs font-normal text-ink-soft">RU {l.students?.university_code}</span>
              </p>
              <p className="text-sm">
                <span className="rounded-lg bg-ink/6 px-1.5 py-0.5 text-xs font-bold">{LEAVE_KIND[l.kind]}</span> {fmtDay(l.starts_on)}
                {l.ends_on ? ` → ${fmtDay(l.ends_on)}` : ''} · {l.reason}
              </p>
              <p className="text-xs text-ink-soft">{l.created_by === 'student' ? 'Pedida por el estudiante' : 'Registrada por el docente'} · {new Date(l.created_at).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' })}</p>
            </div>
            <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', l.status === 'approved' ? 'bg-uap-green/15 text-uap-green' : l.status === 'rejected' ? 'bg-uap-red/12 text-uap-red' : 'bg-uap-gold/20 text-[#8a6416]')}>
              {{ approved: 'Validada', rejected: 'Rechazada', pending: 'Por validar' }[l.status]}
            </span>
            <div className="flex gap-1">
              {l.status !== 'approved' && (
                <Button size="sm" variant="success" onClick={() => void act(l, 'approved')}>
                  Validar
                </Button>
              )}
              {l.status !== 'rejected' && (
                <Button size="sm" variant="secondary" onClick={() => void act(l, 'rejected')}>
                  Rechazar
                </Button>
              )}
            </div>
          </li>
        ))}
        {!shown.length && <li className="p-4 text-center text-sm text-ink-soft">Sin licencias {filter === 'all' ? 'registradas' : 'en este filtro'}.</li>}
      </ul>

      {form && (
        <Modal open onClose={() => setForm(null)} title="Registrar licencia" subtitle="Queda validada: las faltas de esos días pasan a «licencia»." footer={<Button variant="success" onClick={() => void add()} disabled={create.isPending}><Save className="size-5" /> Guardar</Button>}>
          <div className="flex flex-col gap-3">
            <Select label="Estudiante" value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })}>
              <option value="">— Elige —</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.last_names}, {s.first_names} (RU {s.university_code})
                </option>
              ))}
            </Select>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input label="Desde" type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} />
              <Input label="Hasta (opcional)" type="date" value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} />
              <Select label="Tipo" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as LeaveKind })}>
                {Object.entries(LEAVE_KIND).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
            <Textarea label="Motivo" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
        </Modal>
      )}
    </SolidCard>
  )
}
