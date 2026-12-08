import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BookOpenCheck, CalendarCheck2, ClipboardCheck, FileCheck2, Gamepad2, Loader2, Lock, Rocket, Trash2, Users } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { Skeleton } from '../../components/ui/Field'
import { useToast } from '../../components/ui/Toast'
import { useLeaves } from '../../lib/api/attendance'
import { useGradebook } from '../../lib/api/reports'
import { cn } from '../../lib/cn'
import { computeGradebook, type GbData } from '../../lib/gradebook'
import { ALERT_LABEL, followUp } from '../../lib/followup'
import { friendlyError, supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useGradebookClosure } from '../academic/GradebookClosure'
import { courseSubtitle, PageHeader } from './CoursePages'
import { useCourse } from './course'
import { AccessFailuresCard, AppErrorsCard } from './SecurityPanel'

const fmt = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 1 })
const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

/** Indicadores del curso a partir de la libreta (las mismas reglas que la nota final). */
function useKpis(data: GbData | undefined) {
  return useMemo(() => {
    if (!data?.plan?.items.length) return null
    const { rows, items } = computeGradebook(data)
    const pass = Number(data.plan.pass_mark ?? 51)
    const maxScore = Number(data.plan.max_score ?? 100)
    // lo ya evaluado: rubros (sin extras) que tienen al menos una nota
    const evaluated = items.filter((it) => it.kind !== 'extra' && rows.some((r) => r.cells[it.id]?.score != null)).reduce((a, it) => a + Number(it.weight), 0)
    const n = rows.length
    const avg = n ? rows.reduce((a, r) => a + r.final, 0) / n : 0
    // en riesgo: con lo evaluado hasta hoy, va por debajo de la nota de aprobación
    const atRisk = evaluated > 0 ? rows.filter((r) => (r.final / evaluated) * maxScore < pass) : []
    const passed = rows.filter((r) => r.passed).length
    const now = Date.now()
    const scored = new Set((data.detail_scores ?? []).map((x) => `${x.detail_id}|${x.student_id}`))
    // entregas desde Mi aula que todavía no tienen nota, por detalle
    const toReview = new Map<string, number>()
    for (const x of data.submissions ?? []) if (!scored.has(`${x.detail_id}|${x.student_id}`)) toReview.set(x.detail_id, (toReview.get(x.detail_id) ?? 0) + 1)
    const reviews = [...toReview].map(([id, n]) => ({ id, n, title: (data.details ?? []).find((d) => d.id === id)?.title ?? 'Detalle' }))
    const toGrade = (data.details ?? []).filter((d) => !d.closed && d.due_at && new Date(d.due_at).getTime() <= now && !toReview.has(d.id))
    const att = data.attendance ?? []
    const held = att.reduce((a, x) => a + x.held, 0)
    const attended = att.reduce((a, x) => a + x.attended, 0)
    const follow = followUp(data, data.alert_rules).rows.filter((r) => r.level !== 'ok')
    return { n, avg, passed, atRisk, follow, evaluated, maxScore, pass, toGrade, reviews, attendance: held ? (attended / held) * 100 : null, rows }
  }, [data])
}

/** Resumen: lo más importante del curso elegido y accesos directos al trabajo del día. */
export function CourseOverview() {
  const { course, loading } = useCourse()
  const { teacher } = useAuth()
  const first = teacher?.full_name?.split(' ').find((w) => !/^(ing|lic|dr|msc|mgr)\.?$/i.test(w)) ?? ''

  if (loading) return <Skeleton className="h-80" />
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={`${greeting()}${first ? `, ${first}` : ''}`}
        subtitle={course ? courseSubtitle(course) : 'Bienvenido a Yaguar UAP, su plataforma de calificaciones.'}
      />
      <AccessFailuresCard />
      {course ? <CourseBody id={course.id} /> : <NoCourse />}
      <AppErrorsCard />
    </div>
  )
}

function CourseBody({ id }: { id: string }) {
  const gb = useGradebook(id)
  const k = useKpis(gb.data)
  const leaves = useLeaves(id)
  const closure = useGradebookClosure(id)
  const pendingLeaves = (leaves.data ?? []).filter((l) => l.status === 'pending')

  if (gb.isLoading) return <Skeleton className="h-64" />
  return (
    <>
      {closure.data?.closed_at && (
        <p className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-soft">
          <Lock className="size-4" /> La libreta de este curso está cerrada (acta emitida).
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Indicadores del curso">
        <Kpi label="Estudiantes" value={k ? String(k.n) : String(gb.data?.students.length ?? 0)} icon={<Users className="size-4" />} />
        <Kpi label="Promedio acumulado" value={k?.evaluated ? fmt(k.avg) : '—'} hint={k?.evaluated ? `sobre ${fmt(k.evaluated)} pts evaluados` : 'sin notas todavía'} />
        {k && k.evaluated >= k.maxScore ? (
          <Kpi label="Aprobados" value={`${k.passed}`} hint={k.n ? `${Math.round((k.passed / k.n) * 100)} % · nota final ≥ ${k.pass}` : undefined} tone="green" />
        ) : (
          <Kpi
            label="Van aprobando"
            value={k?.evaluated ? `${k.n - k.atRisk.length}` : '—'}
            hint={k?.evaluated ? `${Math.round(((k.n - k.atRisk.length) / Math.max(1, k.n)) * 100)} % con lo evaluado hasta hoy` : 'sin notas todavía'}
            tone="green"
          />
        )}
        <Kpi
          label="En riesgo"
          value={k ? String(k.follow.filter((r) => r.level === 'risk').length) : '—'}
          hint={k ? `${k.follow.filter((r) => r.level === 'watch').length} más requieren atención` : 'sin notas todavía'}
          tone={k && k.follow.some((r) => r.level === 'risk') ? 'red' : undefined}
        />
        <Kpi label="Asistencia" value={k?.attendance != null ? `${fmt(k.attendance)} %` : '—'} hint="promedio del curso" icon={<CalendarCheck2 className="size-4" />} />
      </section>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Accesos directos">
        <Quick to="/admin/curso/asistencia" icon={<CalendarCheck2 className="size-5" />} title="Tomar lista" text="Registrar la asistencia de hoy" />
        <Quick to="/admin/curso/calificaciones" icon={<BookOpenCheck className="size-5" />} title="Calificar" text="Libreta y detalles por parcial" />
        <Quick to="/admin/evaluaciones" icon={<Gamepad2 className="size-5" />} title="Evaluar con YaguarQuiz" text="Evaluaciones, actividades y en vivo" />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Por atender" icon={<ClipboardCheck className="size-4" />}>
          <ul className="divide-y divide-line text-sm">
            {(k?.reviews ?? []).slice(0, 6).map((d) => (
              <li key={`r${d.id}`} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">
                  <b className="font-semibold">{d.n}</b> {d.n === 1 ? 'entrega' : 'entregas'} por calificar · {d.title}
                </span>
                <Link to="/admin/curso/calificaciones?vista=estructura" className="shrink-0 text-xs font-semibold text-[#1F3864] hover:underline dark:text-sky-300">
                  Calificar
                </Link>
              </li>
            ))}
            {(k?.toGrade ?? []).slice(0, 6).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{d.title}</span>
                <Link to="/admin/curso/calificaciones?vista=estructura" className="shrink-0 text-xs font-semibold text-[#1F3864] hover:underline dark:text-sky-300">
                  Calificar
                </Link>
              </li>
            ))}
            {pendingLeaves.slice(0, 4).map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">
                  <FileCheck2 className="mr-1.5 inline size-4 text-[#0f766e]" />
                  Licencia de {l.students?.last_names ?? 'un estudiante'}
                </span>
                <Link to="/admin/curso/licencias" className="shrink-0 text-xs font-semibold text-[#1F3864] hover:underline dark:text-sky-300">
                  Revisar
                </Link>
              </li>
            ))}
            {!k?.toGrade.length && !k?.reviews.length && !pendingLeaves.length && <li className="py-3 text-ink-soft">Nada pendiente. ¡Todo al día!</li>}
          </ul>
        </Panel>

        <Panel title="Seguimiento" icon={<AlertTriangle className="size-4 text-[#8B1A1A]" />}>
          {k && k.follow.length ? (
            <>
              <ul className="divide-y divide-line text-sm">
                {[...k.follow]
                  .sort((a, b) => (a.level === b.level ? (a.current ?? 0) - (b.current ?? 0) : a.level === 'risk' ? -1 : 1))
                  .slice(0, 7)
                  .map((r) => (
                    <li key={r.row.student.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0">
                        <span className="block truncate">{r.row.student.name}</span>
                        <span className="block truncate text-xs text-ink-soft">{r.alerts.map((a) => ALERT_LABEL[a]).join(' · ') || 'Ya no le alcanza para aprobar'}</span>
                      </span>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold', r.level === 'risk' ? 'bg-[#8B1A1A]/10 text-[#8B1A1A] dark:text-red-300' : 'bg-[#C9A23A]/20 text-[#7a5e12] dark:text-amber-200')}>
                        {r.level === 'risk' ? 'En riesgo' : 'Atención'}
                      </span>
                    </li>
                  ))}
              </ul>
              <Link to="/admin/curso/seguimiento" className="mt-2 inline-block text-xs font-semibold text-[#1F3864] hover:underline dark:text-sky-300">
                Ver seguimiento completo ({k.follow.length}) →
              </Link>
            </>
          ) : (
            <p className="py-3 text-sm text-ink-soft">{k?.evaluated ? 'Nadie con alertas: asistencia, entregas y notas al día.' : 'Aparecerán cuando haya notas o asistencia registradas.'}</p>
          )}
        </Panel>
      </div>
    </>
  )
}

function Kpi({ label, value, hint, icon, tone }: { label: string; value: string; hint?: string; icon?: ReactNode; tone?: 'green' | 'red' }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-4">
      <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-ink-soft">
        {icon}
        {label}
      </p>
      <p
        className={cn(
          'tabular mt-1.5 text-2xl font-bold',
          tone === 'green' && 'text-[#1B7339] dark:text-emerald-300',
          tone === 'red' && 'text-[#8B1A1A] dark:text-red-300',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-ink-soft">{hint}</p>}
    </div>
  )
}

function Quick({ to, icon, title, text }: { to: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-xl border border-line bg-surface-2 p-4 transition-colors hover:border-[#1F3864]/40 hover:bg-[#1F3864]/[0.03]">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#1F3864]/8 text-[#1F3864] dark:bg-white/10 dark:text-sky-200">{icon}</span>
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="block text-xs text-ink-soft">{text}</span>
      </span>
    </Link>
  )
}

function Panel({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-4">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Sin cursos: primeros pasos y datos de ejemplo para probar. */
function NoCourse() {
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const [busy, setBusy] = useState<'seed' | 'delete' | null>(null)
  async function seed() {
    setBusy('seed')
    const { error } = await supabase.rpc('seed_demo_data')
    setBusy(null)
    if (error) return toast.error('No se pudo crear el ejemplo', friendlyError(error.message))
    toast.success('Curso de ejemplo creado', 'Elíjalo en el selector de curso.')
    void qc.invalidateQueries()
  }
  async function removeDemo() {
    if (!(await confirm({ title: '¿Borrar los datos de ejemplo?', message: 'Se borra el curso DEMO con sus estudiantes ficticios.', confirmText: 'Borrar', danger: true }))) return
    setBusy('delete')
    const { error } = await supabase.rpc('delete_demo_data')
    setBusy(null)
    if (error) return toast.error('No se pudo borrar', friendlyError(error.message))
    void qc.invalidateQueries()
  }
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-line bg-surface-2 p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Rocket className="size-4 text-[#C9A23A]" /> Primeros pasos
        </h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-ink-soft">
          <li>En «Asignaturas y períodos», cree la gestión, el período y la asignatura.</li>
          <li>Cargue la lista de estudiantes desde Excel.</li>
          <li>Defina la estructura: parciales, rubros y sus pesos (suman 100).</li>
          <li>Registre el horario para que la asistencia se arme sola.</li>
        </ol>
        <Link to="/admin/asignaturas" className="mt-4 inline-block">
          <Button size="sm">Crear mi primera asignatura</Button>
        </Link>
      </div>
      <div className="rounded-xl border border-line bg-surface-2 p-5">
        <h2 className="text-base font-semibold">Datos de ejemplo</h2>
        <p className="mt-1 text-sm text-ink-soft">Un curso DEMO con 12 estudiantes ficticios para probar todo sin tocar datos reales.</p>
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => void seed()} disabled={busy !== null}>
            {busy === 'seed' && <Loader2 className="size-4 animate-spin" />} Cargar ejemplo
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void removeDemo()} disabled={busy !== null}>
            <Trash2 className="size-4" /> Borrar ejemplo
          </Button>
        </div>
      </div>
    </section>
  )
}
