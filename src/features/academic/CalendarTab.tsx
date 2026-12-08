import { CalendarDays, CalendarPlus, Download, Flag, Gamepad2, Inbox, PartyPopper } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState, Skeleton } from '../../components/ui/Field'
import { useSessions } from '../../lib/api/live'
import { TERM_NAME, useStructure } from '../../lib/api/structure'
import { downloadIcs, googleCalendarUrl, type CalItem } from '../../lib/calendar'
import { cn } from '../../lib/cn'

const ICON = { due: Inbox, session: Gamepad2, term: Flag, holiday: PartyPopper, event: CalendarDays }
const LABEL = { due: 'Entrega', session: 'YaguarQuiz', term: 'Parcial', holiday: 'Feriado', event: 'Evento' }
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const dateOf = (it: CalItem) => (it.allDay ? it.start.slice(0, 10) : new Date(new Date(it.start).getTime() - 4 * 3600e3).toISOString().slice(0, 10))
const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long' })
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })

/** Todas las fechas del curso en una agenda: entregas, YaguarQuiz, parciales y feriados. */
export function useCourseCalendar(subjectId: string) {
  const st = useStructure(subjectId)
  const sessions = useSessions()
  const items = useMemo<CalItem[]>(() => {
    const out: CalItem[] = []
    const s = st.data
    if (!s) return out
    for (const t of s.terms) {
      if (t.starts_on) out.push({ id: `t${t.term}s`, title: `Inicio del ${(t.name || TERM_NAME(t.term)).toLowerCase()}`, start: t.starts_on, allDay: true, kind: 'term' })
      if (t.ends_on) out.push({ id: `t${t.term}e`, title: `Cierre del ${(t.name || TERM_NAME(t.term)).toLowerCase()}`, start: t.ends_on, allDay: true, kind: 'term' })
    }
    for (const it of s.items)
      for (const d of it.grading_details)
        if (d.due_at)
          out.push({
            id: d.id,
            title: `${d.allow_submission ? 'Entrega' : 'Fecha'}: ${d.title}`,
            start: d.due_at,
            kind: 'due',
            description: `${it.category} · ${TERM_NAME(it.term)} · ${Number(d.max_points)} pts${d.description ? `\n${d.description}` : ''}`,
          })
    for (const e of s.events) out.push({ id: e.id, title: e.title, start: e.starts_on, end: e.ends_on, allDay: true, kind: e.kind === 'holiday' ? 'holiday' : 'event' })
    for (const x of sessions.data ?? [])
      if (x.subject_id === subjectId && x.mode !== 'live' && (x.scheduled_start || x.scheduled_end))
        out.push({
          id: x.id,
          title: `${x.mode === 'exam' ? 'Examen' : 'Tarea'}: ${x.quizzes?.title ?? 'YaguarQuiz'}`,
          start: x.scheduled_start ?? x.scheduled_end!,
          end: x.scheduled_start ? x.scheduled_end : null,
          kind: 'session',
        })
    return out.sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.start.localeCompare(b.start))
  }, [st.data, sessions.data, subjectId])
  return { items, loading: st.isLoading || sessions.isLoading }
}

export function CalendarTab({ subjectId, label }: { subjectId: string; label: string }) {
  const { items, loading } = useCourseCalendar(subjectId)
  const [past, setPast] = useState(false)
  const t = today()
  const list = items.filter((i) => past || dateOf(i) >= t || (i.end && i.end.slice(0, 10) >= t))
  const byMonth = list.reduce<Record<string, CalItem[]>>((a, i) => {
    const k = dateOf(i).slice(0, 7)
    ;(a[k] ??= []).push(i)
    return a
  }, {})

  if (loading) return <Skeleton className="h-72" />
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-soft">
          Las fechas salen solas de la estructura (parciales y detalles con fecha), del horario y feriados, y de las evaluaciones de YaguarQuiz programadas.
          Los estudiantes ven sus entregas en Mi aula → Tareas y las pueden agregar a su calendario.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setPast((p) => !p)} aria-pressed={past}>
            {past ? 'Ocultar pasadas' : 'Ver también pasadas'}
          </Button>
          <Button onClick={() => downloadIcs(items, `Yaguar UAP · ${label}`, `Calendario ${label}`)} disabled={!items.length} title="Para importar en Google Calendar, Outlook o el celular">
            <Download className="size-4" /> Descargar (.ics)
          </Button>
        </div>
      </div>
      {!list.length ? (
        <EmptyState icon={<CalendarDays className="size-6" />} title="No hay fechas próximas" text="Ponga fechas a los parciales y a los detalles en Calificaciones → Estructura y rubros." />
      ) : (
        Object.entries(byMonth).map(([m, its]) => (
          <section key={m} className="rounded-xl border border-line bg-surface-2">
            <h3 className="border-b border-line px-4 py-2.5 text-sm font-semibold capitalize">
              {new Date(`${m}-15T12:00:00`).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' })}
            </h3>
            <ul className="divide-y divide-line">
              {its.map((i) => {
                const Icon = ICON[i.kind]
                const isPast = dateOf(i) < t
                return (
                  <li key={i.id} className={cn('flex flex-wrap items-center gap-3 px-4 py-2.5', isPast && 'opacity-60')}>
                    <span className="w-36 shrink-0 text-sm first-letter:uppercase">{fmtDay(dateOf(i))}</span>
                    <span
                      className={cn(
                        'flex w-28 shrink-0 items-center gap-1.5 text-xs font-semibold',
                        i.kind === 'due' ? 'text-[#8B1A1A] dark:text-red-300' : i.kind === 'holiday' ? 'text-[#0f766e]' : 'text-[#1F3864] dark:text-sky-300',
                      )}
                    >
                      <Icon className="size-4" /> {LABEL[i.kind]}
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      {i.title}
                      {!i.allDay && <span className="ml-2 text-xs text-ink-soft">{i.kind === 'due' ? `hasta las ${fmtTime(i.start)}` : `${fmtTime(i.start)}${i.end ? ` – ${fmtTime(i.end)}` : ''}`}</span>}
                    </span>
                    <a href={googleCalendarUrl(i)} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-soft hover:bg-ink/5" title="Agregar a Google Calendar">
                      <CalendarPlus className="size-4" /> Google
                    </a>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
