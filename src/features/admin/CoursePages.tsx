import { BookOpenCheck, CalendarClock, FileText, History, Layers, Calculator, BookMarked, ListChecks, Target, Pencil, Trash2, Users, GraduationCap, ScrollText } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Skeleton } from '../../components/ui/Field'
import { useToast } from '../../components/ui/Toast'
import { useDeleteSubject, usePeriods, useSubject } from '../../lib/api/academic'
import { cn } from '../../lib/cn'
import { SubjectModal } from '../academic/AcademicModals'
import { AttendanceTab, LeavesTab } from '../academic/AttendanceTab'
import { AuditTab } from '../academic/AuditTab'
import { RubricsTab } from '../academic/RubricsTab'
import { FollowUpTab } from '../academic/FollowUpTab'
import { CalendarTab } from '../academic/CalendarTab'
import { ClosingTab } from '../academic/ClosingTab'
import { CompetenciesTab } from '../academic/CompetenciesTab'
import { GamificationTab } from '../academic/GamificationTab'
import { GradebookTab } from '../academic/GradebookTab'
import { GradingTab } from '../academic/GradingTab'
import { ScheduleTab } from '../academic/ScheduleTab'
import { StructureTab } from '../academic/StructureTab'
import { TopicsTab } from '../academic/TopicsTab'
import { AulaCard } from '../aula/AulaCard'
import { SessionsPage } from '../sessions/SessionsPage'
import { AnnouncementsTab } from '../communication/AnnouncementsTab'
import { ConsultasTab } from '../communication/ConsultasTab'
import { StudentsTab } from '../students/StudentsTab'
import { periodLabel, useCourse, type CourseOption } from './course'

/** Encabezado sobrio de cada pantalla del curso: título, curso y acciones. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export const courseSubtitle = (c: CourseOption) => `${c.code} · ${c.name} · Paralelo ${c.parallel} · ${periodLabel(c)}`

/** Si todavía no hay cursos, invita a crear el primero. */
function CourseGate({ children }: { children: (c: CourseOption) => ReactNode }) {
  const { course, loading } = useCourse()
  if (loading) return <Skeleton className="h-72" />
  if (!course)
    return (
      <EmptyState
        icon={<GraduationCap className="size-6" />}
        title="Todavía no tiene cursos"
        text="Cree la gestión, el período y su primera asignatura en «Asignaturas y períodos». Luego elíjala en el selector de curso del menú."
        action={
          <Link to="/admin/asignaturas">
            <Button>Ir a Asignaturas y períodos</Button>
          </Link>
        }
      />
    )
  return <div className="flex flex-col gap-5">{children(course)}</div>
}

export function CourseStudentsPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Estudiantes" subtitle={courseSubtitle(c)} />
          <StudentsTab key={c.id} subjectId={c.id} subjectLabel={`${c.code}_${c.parallel}`} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseAttendancePage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Asistencia" subtitle={courseSubtitle(c)} />
          <AttendanceTab key={c.id} subjectId={c.id} showLeaves={false} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseLeavesPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Licencias" subtitle={`${courseSubtitle(c)} · las clases con licencia validada no cuentan para la asistencia`} />
          <LeavesTab key={c.id} subjectId={c.id} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseFollowUpPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Seguimiento" subtitle={`${courseSubtitle(c)} · quién necesita atención y cuánto le falta para aprobar`} />
          <FollowUpTab key={c.id} subjectId={c.id} subjectLabel={`${c.code} – ${c.name}`} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseCalendarPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Calendario" subtitle={courseSubtitle(c)} />
          <CalendarTab key={c.id} subjectId={c.id} label={`${c.code} ${c.parallel}`} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseCoinsPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Monedas y premios" subtitle={`${courseSubtitle(c)} · gamificación del curso`} />
          <GamificationTab key={c.id} subjectId={c.id} label={`${c.code} ${c.parallel}`} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseClosingPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Cierre de gestión" subtitle={`${courseSubtitle(c)} · acta, cierre y privacidad`} />
          <ClosingTab key={c.id} subjectId={c.id} code={c.code} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseAnnouncementsPage() {
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Avisos" subtitle={courseSubtitle(c)} />
          <AnnouncementsTab key={c.id} subjectId={c.id} courseLabel={`${c.code} ${c.parallel}`} portalCode={c.portal_code} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseMessagesPage() {
  const [params] = useSearchParams()
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Consultas" subtitle={`${courseSubtitle(c)} · mensajes privados de los estudiantes desde Mi aula`} />
          <ConsultasTab key={c.id} subjectId={c.id} initialStudent={params.get('estudiante')} />
        </>
      )}
    </CourseGate>
  )
}

export function CourseWorkPage() {
  return <CourseGate>{(c) => <SessionsPage key={c.id} subjectId={c.id} />}</CourseGate>
}

const GRADE_VIEWS = [
  { id: 'libreta', label: 'Libreta', icon: BookOpenCheck },
  { id: 'estructura', label: 'Estructura y rubros', icon: Layers },
  { id: 'plan', label: 'Plan de calificación', icon: Calculator },
  { id: 'rubricas', label: 'Rúbricas', icon: ListChecks },
  { id: 'competencias', label: 'Competencias', icon: Target },
  { id: 'historial', label: 'Historial de cambios', icon: History },
] as const
type GradeView = (typeof GRADE_VIEWS)[number]['id']

/** Calificaciones: libreta (por parcial o completa), estructura de rubros, plan y registro de cambios. */
export function CourseGradesPage() {
  const [params, setParams] = useSearchParams()
  const view: GradeView = GRADE_VIEWS.some((v) => v.id === params.get('vista')) ? (params.get('vista') as GradeView) : 'libreta'
  const go = (v: string) => setParams(v === 'libreta' ? {} : { vista: v }, { replace: true })
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader
            title="Calificaciones"
            subtitle={courseSubtitle(c)}
            actions={
              <>
                <Link to={`/boletin/${c.id}`} target="_blank">
                  <Button variant="secondary" size="sm" title="Una hoja por estudiante con el detalle de sus notas y su asistencia">
                    <ScrollText className="size-4" /> Boletines (PDF)
                  </Button>
                </Link>
                <Link to={`/acta/${c.id}`} target="_blank">
                  <Button variant="secondary" size="sm">
                    <FileText className="size-4" /> Generar acta (PDF)
                  </Button>
                </Link>
              </>
            }
          />
          <Segmented items={GRADE_VIEWS} value={view} onChange={go} />
          {view === 'libreta' && <GradebookTab key={c.id} subjectId={c.id} />}
          {view === 'estructura' && <StructureTab key={c.id} subjectId={c.id} onOpenTab={(t) => (t === 'horario' ? undefined : go(t))} share={{ label: `${c.code} ${c.parallel}`, portalCode: c.portal_code }} />}
          {view === 'plan' && <GradingTab key={c.id} subjectId={c.id} />}
          {view === 'rubricas' && <RubricsTab />}
          {view === 'competencias' && <CompetenciesTab key={c.id} subjectId={c.id} label={`${c.code} ${c.parallel}`} />}
          {view === 'historial' && <AuditTab key={c.id} subjectId={c.id} />}
        </>
      )}
    </CourseGate>
  )
}

const SETTINGS_VIEWS = [
  { id: 'datos', label: 'Datos y aula', icon: Pencil },
  { id: 'horario', label: 'Horario y feriados', icon: CalendarClock },
  { id: 'temas', label: 'Temas', icon: BookMarked },
] as const
type SettingsView = (typeof SETTINGS_VIEWS)[number]['id']

/** Ajustes del curso: datos de la asignatura, código del aula, horario, feriados y temas. */
export function CourseSettingsPage() {
  const [params, setParams] = useSearchParams()
  const view: SettingsView = SETTINGS_VIEWS.some((v) => v.id === params.get('vista')) ? (params.get('vista') as SettingsView) : 'datos'
  return (
    <CourseGate>
      {(c) => (
        <>
          <PageHeader title="Ajustes del curso" subtitle={courseSubtitle(c)} />
          <Segmented items={SETTINGS_VIEWS} value={view} onChange={(v) => setParams(v === 'datos' ? {} : { vista: v }, { replace: true })} />
          {view === 'datos' && <CourseData key={c.id} id={c.id} />}
          {view === 'horario' && <ScheduleTab key={c.id} subjectId={c.id} />}
          {view === 'temas' && <TopicsTab key={c.id} subjectId={c.id} />}
        </>
      )}
    </CourseGate>
  )
}

function CourseData({ id }: { id: string }) {
  const subject = useSubject(id)
  const s = subject.data
  const periods = usePeriods(s?.periods?.academic_year_id)
  const [edit, setEdit] = useState(false)
  const del = useDeleteSubject()
  const confirm = useConfirm()
  const toast = useToast()
  const navigate = useNavigate()
  const { setCourse } = useCourse()
  if (subject.isLoading || !s) return <Skeleton className="h-40" />

  async function remove() {
    const ok = await confirm({
      title: `¿Eliminar ${s!.code} (${s!.parallel})?`,
      message:
        'Se borrarán sus rubros, notas, asistencia, temas, evaluaciones asignadas y resultados. Los estudiantes NO se borran (siguen en su directorio). Esta acción no se puede deshacer.',
      confirmText: 'Eliminar asignatura',
      danger: true,
    })
    if (!ok) return
    try {
      await del.mutateAsync(s!.id)
      setCourse(null)
      toast.success('Asignatura eliminada')
      navigate('/admin')
    } catch (e) {
      toast.error('No se pudo eliminar', (e as Error).message)
    }
  }

  const rows: [string, ReactNode][] = [
    ['Sigla', s.code],
    ['Asignatura', s.name],
    ['Paralelo', s.parallel],
    ['Carrera', s.career ?? '—'],
    ['Semestre', s.semester ?? '—'],
    ['Período', `${s.periods?.name ?? ''} · Gestión ${s.periods?.academic_years?.year ?? ''}`],
  ]
  return (
    <div className="flex flex-col gap-5">
      <section className="max-w-2xl rounded-xl border border-line bg-surface-2 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Datos de la asignatura</h2>
          <Button size="sm" variant="secondary" onClick={() => setEdit(true)}>
            <Pencil className="size-4" /> Editar
          </Button>
        </div>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-soft">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 border-t border-line pt-4">
          <Button size="sm" variant="ghost" className="!text-[#8B1A1A] dark:!text-red-300" onClick={() => void remove()}>
            <Trash2 className="size-4" /> Eliminar asignatura
          </Button>
        </div>
      </section>
      <AulaCard subjectId={s.id} code={s.portal_code} />
      <SubjectModal open={edit} onClose={() => setEdit(false)} periods={periods.data ?? []} subject={s} />
    </div>
  )
}

/** Control segmentado (pestañas sobrias, desplazables en el celular). */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { id: T; label: string; icon?: typeof Users }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
      {items.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'relative flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm font-medium transition-colors',
            value === t.id ? 'text-[#1F3864] dark:text-sky-200' : 'text-ink-soft hover:text-ink',
          )}
        >
          {t.icon && <t.icon className="size-4" />}
          {t.label}
          {value === t.id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#C9A23A]" />}
        </button>
      ))}
    </div>
  )
}

/** Enlaces antiguos (/admin/asignaturas/:id?tab=…) llevan a la pantalla nueva del curso. */
const OLD_TABS: Record<string, string> = {
  estudiantes: '/admin/curso/estudiantes',
  asistencia: '/admin/curso/asistencia',
  estructura: '/admin/curso/calificaciones?vista=estructura',
  libreta: '/admin/curso/calificaciones',
  plan: '/admin/curso/calificaciones?vista=plan',
  historial: '/admin/curso/calificaciones?vista=historial',
  horario: '/admin/curso/ajustes?vista=horario',
  temas: '/admin/curso/ajustes?vista=temas',
}
export function OldSubjectRedirect() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { courses, loading, setCourse } = useCourse()
  const navigate = useNavigate()
  const tab = params.get('tab') ?? ''
  useEffect(() => {
    if (loading) return
    if (courses.some((c) => c.id === id)) {
      setCourse(id)
      navigate(OLD_TABS[tab] ?? '/admin', { replace: true })
    } else navigate('/admin/asignaturas', { replace: true })
  }, [loading, courses, id, tab, setCourse, navigate])
  return <Skeleton className="h-40" />
}
