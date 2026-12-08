import { CalendarOff, Clock, Plus, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { SolidCard } from '../../components/ui/Card'
import { useConfirm } from '../../components/ui/Confirm'
import { Skeleton } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { useToast } from '../../components/ui/Toast'
import { WEEKDAYS, useDeleteEvent, useSaveEvent, useSaveSchedule, useStructure, type CalendarEvent, type ScheduleRow } from '../../lib/api/structure'
import { cn } from '../../lib/cn'

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })

/** Horario de clases + feriados y eventos (los días sin clase no cuentan como falta). */
export function ScheduleTab({ subjectId }: { subjectId: string }) {
  const st = useStructure(subjectId)
  if (st.isLoading || !st.data) return <Skeleton className="h-96" />
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <ScheduleEditor key={JSON.stringify(st.data.schedule)} subjectId={subjectId} initial={st.data.schedule} />
      <EventsEditor subjectId={subjectId} events={st.data.events} />
    </div>
  )
}

function ScheduleEditor({ subjectId, initial }: { subjectId: string; initial: ScheduleRow[] }) {
  const toast = useToast()
  const save = useSaveSchedule(subjectId)
  const [rows, setRows] = useState<ScheduleRow[]>(initial)
  const [dirty, setDirty] = useState(false)
  const upd = (i: number, patch: Partial<ScheduleRow>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    setDirty(true)
  }
  async function onSave() {
    for (const r of rows) if (!r.starts_at || !r.ends_at || r.ends_at <= r.starts_at) return toast.error(`${WEEKDAYS[r.weekday]}: la hora final debe ser después de la inicial`)
    try {
      await save.mutateAsync(rows)
      setDirty(false)
      toast.success('Horario guardado')
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  return (
    <SolidCard>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold">
          <Clock className="size-5 text-uap-gold" /> Horario de clases
        </h3>
        <Button size="sm" variant="success" disabled={!dirty || save.isPending} onClick={() => void onSave()}>
          <Save className="size-4" /> {dirty ? 'Guardar horario' : 'Guardado ✓'}
        </Button>
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface-2 p-2">
            <select
              value={r.weekday}
              onChange={(e) => upd(i, { weekday: Number(e.target.value) })}
              className="h-10 rounded-xl border-2 border-line bg-surface px-2 font-semibold"
              aria-label="Día"
            >
              {WEEKDAYS.slice(1).map((d, k) => (
                <option key={d} value={k + 1}>
                  {d}
                </option>
              ))}
            </select>
            <input type="time" value={r.starts_at} onChange={(e) => upd(i, { starts_at: e.target.value })} className="h-10 rounded-xl border-2 border-line bg-surface px-2" aria-label="Desde" />
            <span className="text-ink-soft">—</span>
            <input type="time" value={r.ends_at} onChange={(e) => upd(i, { ends_at: e.target.value })} className="h-10 rounded-xl border-2 border-line bg-surface px-2" aria-label="Hasta" />
            <input
              value={r.room ?? ''}
              placeholder="Aula / laboratorio"
              onChange={(e) => upd(i, { room: e.target.value })}
              className="h-10 min-w-0 flex-1 rounded-xl border-2 border-line bg-surface px-3"
              aria-label="Aula"
            />
            <button
              onClick={() => {
                setRows((rs) => rs.filter((_, j) => j !== i))
                setDirty(true)
              }}
              className="grid size-10 place-items-center rounded-xl text-ink-soft hover:bg-uap-red/10 hover:text-uap-red"
              aria-label="Quitar"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <button
        onClick={() => {
          setRows((rs) => [...rs, { weekday: 1, starts_at: '08:00', ends_at: '09:30', room: null }])
          setDirty(true)
        }}
        className="mt-3 flex items-center gap-1 text-sm font-semibold text-uap-green dark:text-game-selva"
      >
        <Plus className="size-4" /> Agregar día
      </button>
      <p className="mt-3 text-xs text-ink-soft">Con el horario y las fechas de cada parcial, el sistema arma solo el calendario de clases para la asistencia.</p>
    </SolidCard>
  )
}

function EventsEditor({ subjectId, events }: { subjectId: string; events: CalendarEvent[] }) {
  const toast = useToast()
  const confirm = useConfirm()
  const save = useSaveEvent(subjectId)
  const del = useDeleteEvent(subjectId)
  const [f, setF] = useState({ title: '', starts_on: '', ends_on: '', all: false, cancels: true })

  async function add() {
    if (!f.title.trim() || !f.starts_on) return toast.error('Pon el nombre y la fecha')
    if (f.ends_on && f.ends_on < f.starts_on) return toast.error('La fecha final es antes que la inicial')
    try {
      await save.mutateAsync({
        title: f.title,
        starts_on: f.starts_on,
        ends_on: f.ends_on || null,
        subject_id: f.all ? null : subjectId,
        kind: f.cancels ? 'holiday' : 'event',
        cancels_class: f.cancels,
      })
      setF({ title: '', starts_on: '', ends_on: '', all: f.all, cancels: true })
      toast.success('Agregado al calendario')
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  async function remove(e: CalendarEvent) {
    if (!(await confirm({ title: `¿Quitar «${e.title}»?`, message: 'Los días de este evento vuelven a contar como clase.', confirmText: 'Quitar', danger: true }))) return
    try {
      await del.mutateAsync(e.id)
    } catch (err) {
      toast.error('No se pudo quitar', (err as Error).message)
    }
  }

  return (
    <SolidCard>
      <h3 className="mb-4 flex items-center gap-2 font-display text-lg font-bold">
        <CalendarOff className="size-5 text-[#E07A1F]" /> Feriados y eventos
      </h3>
      <div className="grid gap-2 rounded-2xl border border-line bg-surface-2 p-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Input label="Nombre" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ej. Ensayos para entrada universitaria" />
        </div>
        <Input label="Desde" type="date" value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} />
        <Input label="Hasta (opcional)" type="date" value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} />
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={f.cancels} onChange={(e) => setF({ ...f, cancels: e.target.checked })} className="size-5 accent-uap-green" />
          No hay clase (no cuenta como falta)
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={f.all} onChange={(e) => setF({ ...f, all: e.target.checked })} className="size-5 accent-uap-green" />
          Para todas mis asignaturas
        </label>
        <Button size="sm" className="sm:col-span-2" onClick={() => void add()} disabled={save.isPending}>
          <Plus className="size-4" /> Agregar
        </Button>
      </div>
      <ul className="mt-3 flex flex-col gap-2">
        {events.map((e) => (
          <li key={e.id} className="flex items-center gap-3 rounded-2xl border border-line p-3">
            <span className={cn('size-3 shrink-0 rounded-full', e.cancels_class ? 'bg-[#E07A1F]' : 'bg-uap-blue')} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">{e.title}</p>
              <p className="text-xs text-ink-soft">
                {fmtDay(e.starts_on)}
                {e.ends_on && e.ends_on !== e.starts_on ? ` → ${fmtDay(e.ends_on)}` : ''} · {e.cancels_class ? 'sin clase' : 'con clase'}
                {e.subject_id ? '' : ' · todas las asignaturas'}
              </p>
            </div>
            <button onClick={() => void remove(e)} className="grid size-9 place-items-center rounded-xl text-ink-soft hover:bg-uap-red/10 hover:text-uap-red" aria-label={`Quitar ${e.title}`}>
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
        {!events.length && <li className="p-4 text-center text-sm text-ink-soft">Sin feriados ni eventos registrados.</li>}
      </ul>
    </SolidCard>
  )
}
