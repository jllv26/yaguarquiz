import { Bell, FileCheck2, Gift, Inbox, MessagesSquare, ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { markSeen, seenAt, useTeacherFeed, type TeacherEvent } from '../../lib/api/communication'
import { cn } from '../../lib/cn'
import { useCourse } from './course'

const ICON = { submission: Inbox, leave: FileCheck2, message: MessagesSquare, locked: ShieldAlert, redemption: Gift }
const LABEL: Record<TeacherEvent['type'], string> = {
  submission: 'Entrega por calificar',
  leave: 'Licencia por validar',
  message: 'Consulta sin leer',
  locked: 'Acceso pausado',
  redemption: 'Canje por validar',
}
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 60) return `hace ${Math.max(1, m)} min`
  const h = Math.round(m / 60)
  if (h < 24) return `hace ${h} h`
  return new Date(iso).toLocaleDateString('es-BO', { day: '2-digit', month: 'short' })
}

/** Contadores por pantalla del curso elegido (para el menú). */
export function useNavBadges(): Record<string, number> {
  const feed = useTeacherFeed()
  const { course } = useCourse()
  const ev = (feed.data ?? []).filter((e) => e.subject_id === course?.id)
  return {
    '/admin/curso/consultas': ev.filter((e) => e.type === 'message').length,
    '/admin/curso/licencias': ev.filter((e) => e.type === 'leave').length,
    '/admin/curso/monedas': ev.filter((e) => e.type === 'redemption').length,
  }
}

/** Campana del panel: lo que pide su atención en todos sus cursos. */
export function NotificationBell() {
  const feed = useTeacherFeed()
  const { setCourse } = useCourse()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => seenAt('teacher'))
  const box = useRef<HTMLDivElement>(null)
  const events = feed.data ?? []
  const fresh = events.filter((e) => !seen || e.at > seen).length

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  function go(e: TeacherEvent) {
    if (e.subject_id) setCourse(e.subject_id)
    setOpen(false)
    navigate(
      e.type === 'submission'
        ? '/admin/curso/calificaciones?vista=estructura'
        : e.type === 'leave'
          ? '/admin/curso/licencias'
          : e.type === 'message'
            ? `/admin/curso/consultas?estudiante=${e.ref}`
            : e.type === 'redemption'
              ? '/admin/curso/monedas'
              : '/admin',
    )
  }

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o)
          if (!open) {
            markSeen('teacher')
            setTimeout(() => setSeen(seenAt('teacher')), 1500)
          }
        }}
        className="relative rounded-md p-2 text-ink-soft hover:bg-ink/5"
        aria-label={`Notificaciones${events.length ? ` (${events.length})` : ''}`}
        aria-expanded={open}
      >
        <Bell className="size-5" />
        {events.length > 0 && (
          <span className={cn('absolute right-1 top-1 grid min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold leading-4 text-white', fresh ? 'bg-[#8B1A1A]' : 'bg-ink-soft')}>
            {events.length > 9 ? '9+' : events.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-[min(92vw,360px)] overflow-hidden rounded-xl border border-line bg-surface-2 shadow-xl">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">Para atender</p>
          <ul className="max-h-[60vh] overflow-y-auto">
            {events.map((e, i) => {
              const Icon = ICON[e.type]
              return (
                <li key={`${e.type}-${e.ref}-${i}`}>
                  <button onClick={() => go(e)} className="flex w-full items-start gap-3 border-b border-line px-4 py-2.5 text-left hover:bg-ink/[0.03]">
                    <Icon className={cn('mt-0.5 size-4 shrink-0', e.type === 'locked' ? 'text-[#8B1A1A]' : 'text-[#1F3864] dark:text-sky-300')} />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2 text-xs text-ink-soft">
                        <span>
                          {LABEL[e.type]}
                          {e.subject_code ? ` · ${e.subject_code}` : ''}
                        </span>
                        <span className="shrink-0">{ago(e.at)}</span>
                      </span>
                      <span className={cn('block truncate text-sm', (!seen || e.at > seen) && 'font-semibold')}>{e.who}</span>
                      <span className="block truncate text-xs text-ink-soft">{e.title}</span>
                    </span>
                  </button>
                </li>
              )
            })}
            {!events.length && <li className="px-4 py-6 text-center text-sm text-ink-soft">Nada pendiente. ¡Todo al día!</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
