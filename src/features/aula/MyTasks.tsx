import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, CheckCircle2, Clock, Download, ExternalLink, Inbox, Lock, Send, Upload } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { portalSubmit, portalTasks, type PortalTask } from '../../lib/api/portal'
import { cn } from '../../lib/cn'
import { lateDays } from '../../lib/gradebook'
import { downloadIcs, googleCalendarUrl, type CalItem } from '../../lib/calendar'

const fmt = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 2 })
const when = (iso: string) => new Date(iso).toLocaleString('es-BO', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const ERR: Record<string, string> = {
  link: 'Pega un enlace completo que empiece con https:// (Google Drive, YouTube, Canva…).',
  late: 'La fecha límite ya pasó y esta tarea no recibe entregas atrasadas.',
  closed: 'Esta tarea ya está cerrada.',
  graded: 'Tu entrega ya fue calificada; no se puede cambiar.',
  task: 'Esta tarea ya no existe.',
  locked: 'Demasiados intentos con el CI equivocado. Espera 15 minutos.',
}

type State = 'todo' | 'late' | 'sent' | 'graded' | 'closed'
function stateOf(t: PortalTask, now: number): State {
  if (t.score && t.score.status !== 'excused') return 'graded'
  if (t.submission) return 'sent'
  if (t.closed) return 'closed'
  if (t.due_at && new Date(t.due_at).getTime() < now) return t.late_policy === 'reject' ? 'closed' : 'late'
  return 'todo'
}
const BADGE: Record<State, { label: string; cls: string }> = {
  todo: { label: 'Por entregar', cls: 'bg-uap-gold/20 text-[#7a5e12]' },
  late: { label: 'Atrasada', cls: 'bg-uap-red/12 text-uap-red' },
  sent: { label: 'Entregada', cls: 'bg-uap-blue/10 text-uap-blue' },
  graded: { label: 'Calificada', cls: 'bg-uap-green/15 text-uap-green' },
  closed: { label: 'Cerrada', cls: 'bg-ink/8 text-ink-soft' },
}

/** «Mis tareas»: lo que el docente pidió entregar, con su fecha límite; se entrega pegando un enlace. */
export function MyTasks({ code, ru, ci }: { code: string; ru: string; ci: string }) {
  const q = useQuery({ queryKey: ['portal-tasks', code, ru], queryFn: () => portalTasks(code, ru, ci), staleTime: 30_000 })
  const [now] = useState(() => Date.now())
  if (q.isLoading) return <Skeleton className="h-64" />
  if (!q.data || !q.data.ok) return <Card className="text-center text-ink-soft">No se pudieron cargar tus tareas. Toca ↻ para intentar otra vez.</Card>
  const tasks = q.data.tasks
  if (!tasks.length)
    return (
      <Card className="flex flex-col items-center gap-2 text-center text-ink-soft">
        <Inbox className="size-8" /> Por ahora no hay tareas para entregar en esta materia.
      </Card>
    )
  const order: State[] = ['late', 'todo', 'sent', 'graded', 'closed']
  const upcoming = tasks.filter((t) => t.due_at && new Date(t.due_at).getTime() > now && !t.closed)
  const sorted = [...tasks].sort((a, b) => order.indexOf(stateOf(a, now)) - order.indexOf(stateOf(b, now)))
  return (
    <div className="flex flex-col gap-3">
      {q.data.gradebook_closed && (
        <Card className="flex items-center gap-2 text-sm text-ink-soft">
          <Lock className="size-4" /> Las notas de esta materia ya están cerradas: no se reciben más entregas.
        </Card>
      )}
      {upcoming.length > 0 && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => downloadIcs(upcoming.map(calItem), `Entregas ${code}`, `Entregas ${code}`)}
          title="Para tu calendario de Google o del celular, con recordatorio un día antes"
        >
          <Download className="size-4" /> Agregar todas las fechas a mi calendario
        </Button>
      )}
      {sorted.map((t) => (
        <TaskCard key={t.id} t={t} state={stateOf(t, now)} code={code} ru={ru} ci={ci} />
      ))}
    </div>
  )
}

const calItem = (t: PortalTask): CalItem => ({
  id: t.id,
  title: `Entrega: ${t.title}`,
  start: t.due_at!,
  kind: 'due',
  description: `${t.category} · parcial ${t.term} · vale ${fmt(Number(t.max_points))} pts. Entrégala en Mi aula.`,
})

function TaskCard({ t, state, code, ru, ci }: { t: PortalTask; state: State; code: string; ru: string; ci: string }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState(t.submission?.link ?? '')
  const [note, setNote] = useState(t.submission?.note ?? '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  const canSubmit = state === 'todo' || state === 'late' || (state === 'sent' && !t.closed)
  const late = t.submission ? lateDays(t.due_at, t.submission.submitted_at) : 0

  async function send() {
    setSending(true)
    setMsg(null)
    try {
      const r = await portalSubmit(code, ru, ci, t.id, link.trim(), note.trim())
      if (!r.ok) return setMsg({ ok: false, text: ERR[r.error] ?? 'No se pudo enviar. Intenta de nuevo.' })
      setMsg({ ok: true, text: r.late ? 'Entregada con atraso. El docente la revisará.' : '¡Entregada! El docente la revisará.' })
      setOpen(false)
      void qc.invalidateQueries({ queryKey: ['portal-tasks', code, ru] })
    } catch {
      setMsg({ ok: false, text: 'Sin conexión a internet. Revisa el wifi e intenta de nuevo.' })
    } finally {
      setSending(false)
    }
  }

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">
            {t.category} · parcial {t.term}
          </p>
          <h3 className="font-display text-lg font-black leading-snug">{t.title}</h3>
        </div>
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', BADGE[state].cls)}>{BADGE[state].label}</span>
      </div>
      {t.description && <p className="whitespace-pre-line text-sm text-ink-soft">{t.description}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="flex items-center gap-1">
          <Clock className="size-4 text-ink-soft" /> {t.due_at ? `Hasta el ${when(t.due_at)}` : 'Sin fecha límite'}
        </span>
        {t.due_at && (state === 'todo' || state === 'sent') && (
          <a href={googleCalendarUrl(calItem(t))} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 text-xs font-semibold text-uap-blue underline dark:text-game-electric">
            <CalendarPlus className="size-3.5" /> Google Calendar
          </a>
        )}
        <span className="text-ink-soft">Vale {fmt(Number(t.max_points))} pts</span>
        {t.late_policy === 'penalty' && Number(t.late_penalty) > 0 && <span className="text-ink-soft">Atraso: −{fmt(Number(t.late_penalty))} % por día</span>}
        {t.late_policy === 'reject' && <span className="text-ink-soft">No se recibe fuera de plazo</span>}
      </p>

      {t.submission && (
        <p className="flex flex-wrap items-center gap-1 rounded-xl bg-uap-blue/6 px-3 py-2 text-sm">
          <CheckCircle2 className="size-4 text-uap-green" /> Entregaste el {when(t.submission.submitted_at)}
          {late > 0 && <span className="font-semibold text-uap-red"> ({late} {late === 1 ? 'día' : 'días'} de atraso)</span>} ·{' '}
          {t.submission.link ? (
            <a href={t.submission.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 font-semibold underline">
              ver mi entrega <ExternalLink className="size-3.5" />
            </a>
          ) : (
            <span className="text-ink-soft">el enlace ya no se guarda (gestión cerrada)</span>
          )}
        </p>
      )}

      {t.score && (
        <div className="rounded-xl bg-uap-green/8 px-3 py-2 text-sm">
          <p className="font-semibold">
            Nota:{' '}
            {t.score.status === 'excused'
              ? 'justificado (no cuenta)'
              : t.score.status === 'missing'
                ? `0 de ${fmt(Number(t.max_points))} (no presentó)`
                : `${fmt(Number(t.score.points))} de ${fmt(Number(t.max_points))}`}
          </p>
          {t.score.feedback && <p className="mt-0.5 text-ink-soft">«{t.score.feedback}»</p>}
        </div>
      )}

      {msg && (
        <p role="status" className={cn('rounded-xl px-3 py-2 text-sm font-semibold', msg.ok ? 'bg-uap-green/12 text-uap-green' : 'bg-uap-red/10 text-uap-red')}>
          {msg.text}
        </p>
      )}

      {canSubmit &&
        (open ? (
          <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
            <Input label="Enlace de tu trabajo" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/…" inputMode="url" autoFocus />
            <p className="text-xs text-ink-soft">Sube tu archivo a Google Drive (o YouTube, Canva…) y comparte el enlace con «cualquier persona con el enlace».</p>
            <Textarea label="Comentario (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button size="sm" variant="success" onClick={() => void send()} disabled={sending || !link.trim()}>
                <Send className="size-4" /> {t.submission ? 'Reemplazar entrega' : 'Entregar'}
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant={t.submission ? 'secondary' : 'success'} className="self-start" onClick={() => setOpen(true)}>
            <Upload className="size-4" /> {t.submission ? 'Cambiar mi entrega' : 'Entregar tarea'}
          </Button>
        ))}
    </Card>
  )
}
