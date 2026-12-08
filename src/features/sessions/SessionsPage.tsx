import { motion } from 'framer-motion'
import { BookOpenCheck, CalendarClock, Home, MonitorPlay, Radio, Rocket, Trash2, Trophy, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { SolidCard } from '../../components/ui/Card'
import { Badge, EmptyState, Select, Skeleton } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { useToast } from '../../components/ui/Toast'
import { Modal } from '../../components/ui/Modal'
import { useDeleteSession, useSessions, type Phase, type SessionListRow } from '../../lib/api/live'
import { useQuizzes } from '../../lib/api/quizzes'
import { fmtDateTime } from '../../lib/dates'
import { LaunchModal, launchHint } from './LaunchModal'

const PHASE: Record<Phase, string> = {
  lobby: 'Sala de espera',
  countdown: 'En juego',
  question: 'En juego',
  reveal: 'En juego',
  leaderboard: 'En juego',
  finished: 'Terminada',
}

/** Estado visible de una sesión (en examen/tarea depende de la hora de apertura y cierre). */
function stateOf(s: SessionListRow, now: number): { label: string; open: boolean; tone: 'green' | 'gold' | 'neutral' } {
  if (s.mode === 'live') return { label: PHASE[s.phase], open: s.status !== 'finished', tone: s.status !== 'finished' ? 'green' : 'neutral' }
  if (s.status === 'finished' || (s.scheduled_end && new Date(s.scheduled_end).getTime() <= now)) return { label: 'Cerrada', open: false, tone: 'neutral' }
  if (s.scheduled_start && new Date(s.scheduled_start).getTime() > now) return { label: 'Programada', open: true, tone: 'gold' }
  return { label: 'Abierta', open: true, tone: 'green' }
}
const MODE = {
  live: { label: 'En vivo', icon: MonitorPlay },
  exam: { label: 'Examen', icon: BookOpenCheck },
  homework: { label: 'Tarea', icon: Home },
} as const

/**
 * Sesiones de YaguarQuiz. Con subjectId muestra solo las tareas y exámenes de ese curso
 * (pantalla «Trabajos y tareas» del menú Curso).
 */
export function SessionsPage({ subjectId }: { subjectId?: string } = {}) {
  const sessions = useSessions()
  const [pick, setPick] = useState(false)
  const [now] = useState(() => Date.now())
  const rows = (sessions.data ?? []).filter((s) => !subjectId || (s.subject_id === subjectId && s.mode !== 'live'))
  const active = rows.filter((s) => stateOf(s, now).open)
  const done = rows.filter((s) => !stateOf(s, now).open)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black">{subjectId ? 'Trabajos y tareas' : 'En vivo y sesiones'}</h1>
          <p className="text-ink-soft">
            {subjectId ? 'Tareas y exámenes asignados a este curso: abiertos, programados y cerrados.' : 'Partidas en vivo, exámenes programados y tareas de todos sus cursos.'}
          </p>
        </div>
        <Button variant="success" size="lg" onClick={() => setPick(true)}>
          <Rocket className="size-5" /> Nueva sesión
        </Button>
      </div>

      {sessions.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : !rows.length ? (
        <SolidCard className="p-8">
          <EmptyState
            icon={<Radio className="size-8" />}
            title="Aún no lanzaste ninguna sesión"
            text="Publica una evaluación y presiona “Nueva sesión”. Tus estudiantes entran con el PIN desde su celular o la PC del laboratorio."
            action={
              <Button variant="success" onClick={() => setPick(true)}>
                <Rocket className="size-4" /> Nueva sesión
              </Button>
            }
          />
        </SolidCard>
      ) : (
        <>
          {active.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <span className="size-2.5 animate-pulse rounded-full bg-game-coral" /> Abiertas y programadas
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {active.map((s) => (
                  <SessionCard key={s.id} s={s} now={now} />
                ))}
              </div>
            </section>
          )}
          {done.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="font-display text-xl font-bold">Terminadas y cerradas</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {done.map((s) => (
                  <SessionCard key={s.id} s={s} now={now} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
      <PickQuizModal open={pick} onClose={() => setPick(false)} />
    </div>
  )
}

function SessionCard({ s, now }: { s: SessionListRow; now: number }) {
  const n = s.participants[0]?.count ?? 0
  const st = stateOf(s, now)
  const open = st.open
  const live = s.mode === 'live'
  const M = MODE[(s.mode as keyof typeof MODE) ?? 'live'] ?? MODE.live
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <SolidCard className="flex h-full flex-col gap-2 p-5" style={{ borderTop: `5px solid ${s.subjects?.theme_color ?? '#1B7339'}` }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-ink-soft">
            {s.subjects?.code} · Paralelo {s.subjects?.parallel}
          </span>
          <span className="flex items-center gap-1.5">
            <Badge tone="neutral">
              <M.icon className="mr-1 inline size-3.5" />
              {M.label}
            </Badge>
            <Badge tone={st.tone}>{st.label}</Badge>
          </span>
        </div>
        <h3 className="font-display text-lg font-bold leading-snug">{s.quizzes?.title ?? 'Evaluación eliminada'}</h3>
        <p className="flex items-center gap-3 text-sm text-ink-soft">
          <span className="flex items-center gap-1">
            <Users className="size-4" /> {n}
          </span>
          {live && <span>{fmtDateTime(s.created_at)}</span>}
          {open && <span className="font-display font-black tracking-widest text-ink">PIN {s.pin}</span>}
        </p>
        {!live && (
          <p className="flex items-center gap-1.5 text-sm text-ink-soft">
            <CalendarClock className="size-4 shrink-0" />
            {s.scheduled_start ? fmtDateTime(s.scheduled_start) : fmtDateTime(s.created_at)} → {s.scheduled_end ? fmtDateTime(s.scheduled_end) : 'sin cierre'}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          <DeleteSessionButton s={s} />
          <Link to={`/host/${s.id}`}>
            <Button size="sm" variant={open ? 'primary' : 'secondary'}>
              {open ? <MonitorPlay className="size-4" /> : <Trophy className="size-4" />}
              {open ? (live ? 'Abrir proyector' : 'Abrir monitor') : 'Ver resultados'}
            </Button>
          </Link>
        </div>
      </SolidCard>
    </motion.div>
  )
}

/** Botón Eliminar con confirmación. Si alguien ya la entregó, pide escribir ELIMINAR. */
function DeleteSessionButton({ s }: { s: SessionListRow }) {
  const [open, setOpen] = useState(false)
  const [txt, setTxt] = useState('')
  const del = useDeleteSession()
  const toast = useToast()
  const n = s.participants[0]?.count ?? 0
  const needWord = n > 0
  const ok = !needWord || txt.trim().toUpperCase() === 'ELIMINAR'
  const title = s.quizzes?.title ?? 'esta sesión'
  return (
    <>
      <Button size="sm" variant="ghost" className="text-uap-red dark:text-game-coral" onClick={() => setOpen(true)} aria-label={`Eliminar ${title}`}>
        <Trash2 className="size-4" /> Eliminar
      </Button>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false)
          setTxt('')
        }}
        title="¿Eliminar esta tarea?"
        subtitle={title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={!ok || del.isPending}
              onClick={() =>
                del.mutate(s.id, {
                  onSuccess: () => {
                    setOpen(false)
                    setTxt('')
                    toast.success('Eliminada', 'Ya no aparece en el aula de los estudiantes ni en la libreta.')
                  },
                  onError: (e) => toast.error('No se pudo eliminar', (e as Error).message),
                })
              }
            >
              <Trash2 className="size-4" /> {del.isPending ? 'Eliminando…' : 'Sí, eliminar'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <p>Desaparece del aula de los estudiantes y de la libreta de notas. No se puede deshacer.</p>
          {needWord ? (
            <>
              <p className="rounded-2xl bg-uap-red/10 p-3 font-semibold text-uap-red ring-1 ring-uap-red/30 dark:text-game-coral">
                {n === 1 ? '1 estudiante ya entró' : `${n} estudiantes ya entraron`} a esta tarea: se borrarán sus intentos y sus notas.
              </p>
              <Input label="Para confirmar, escriba ELIMINAR" value={txt} onChange={(e) => setTxt(e.target.value)} autoComplete="off" />
            </>
          ) : (
            <p className="text-ink-soft">Nadie entró todavía, así que no se pierde ninguna nota.</p>
          )}
        </div>
      </Modal>
    </>
  )
}

function PickQuizModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const quizzes = useQuizzes()
  const published = (quizzes.data ?? []).filter((q) => q.status === 'published' && (q.questions[0]?.count ?? 0) > 0)
  const [id, setId] = useState('')
  const [launch, setLaunch] = useState(false)
  const quiz = published.find((q) => q.id === (id || published[0]?.id)) ?? null
  return (
    <>
      <Modal
        open={open && !launch}
        onClose={onClose}
        title="Nueva sesión"
        subtitle="Elige la evaluación (solo aparecen las publicadas)"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={!quiz} onClick={() => setLaunch(true)}>
              Continuar
            </Button>
          </>
        }
      >
        {published.length ? (
          <Select label="Evaluación" value={quiz?.id ?? ''} onChange={(e) => setId(e.target.value)}>
            {published.map((q) => (
              <option key={q.id} value={q.id}>
                {q.subjects?.code} · {q.title} ({q.questions[0]?.count} preguntas)
              </option>
            ))}
          </Select>
        ) : (
          <p className="text-ink-soft">
            No tienes evaluaciones publicadas. Ve a <Link className="font-semibold text-uap-blue underline dark:text-game-electric" to="/admin/evaluaciones">Evaluaciones</Link>, abre una y presiona “Publicar”.
          </p>
        )}
      </Modal>
      <LaunchModal
        open={launch}
        onClose={() => {
          setLaunch(false)
          onClose()
        }}
        quiz={quiz ? { id: quiz.id, title: quiz.title, subject_id: quiz.subject_id, questionCount: quiz.questions[0]?.count, launch: launchHint(quiz.settings) } : null}
      />
    </>
  )
}
