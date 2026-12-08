import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { ConfirmProvider } from '../components/ui/Confirm'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../features/auth/AuthProvider'
import { HomePage } from '../features/home/HomePage'
import { ErrorBoundary } from './ErrorBoundary'
import { UiSounds } from './UiSounds'

/**
 * HashRouter: las rutas quedan como /#/play/123456 para que GitHub Pages
 * nunca devuelva 404 al recargar la página.
 */
// El inicio carga de inmediato; todo lo demás se descarga solo cuando se necesita.
const StudentPortalPage = lazy(() => import('../features/aula/StudentPortalPage').then((m) => ({ default: m.StudentPortalPage })))
const PlayPage = lazy(() => import('../features/play/PlayPage').then((m) => ({ default: m.PlayPage })))
const LoginPage = lazy(() => import('../features/auth/LoginPage').then((m) => ({ default: m.LoginPage })))
const PrivacyPage = lazy(() => import('../features/home/PrivacyPage').then((m) => ({ default: m.PrivacyPage })))
const HelpPage = lazy(() => import('../features/home/HelpPage').then((m) => ({ default: m.HelpPage })))
const NotFound = lazy(() => import('../features/home/NotFound').then((m) => ({ default: m.NotFound })))
const AcademicPage = lazy(() => import('../features/academic/AcademicPage').then((m) => ({ default: m.AcademicPage })))
const StudentsPage = lazy(() => import('../features/students/StudentsPage').then((m) => ({ default: m.StudentsPage })))
const CourseOverview = lazy(() => import('../features/admin/CourseOverview').then((m) => ({ default: m.CourseOverview })))
const coursePage = <K extends 'CourseStudentsPage' | 'CourseFollowUpPage' | 'CourseCalendarPage' | 'CourseCoinsPage' | 'CourseAnnouncementsPage' | 'CourseMessagesPage' | 'CourseAttendancePage' | 'CourseGradesPage' | 'CourseWorkPage' | 'CourseLeavesPage' | 'CourseSettingsPage' | 'CourseClosingPage' | 'OldSubjectRedirect'>(k: K) =>
  lazy(() => import('../features/admin/CoursePages').then((m) => ({ default: m[k] })))
const CourseStudentsPage = coursePage('CourseStudentsPage')
const CourseAttendancePage = coursePage('CourseAttendancePage')
const CourseGradesPage = coursePage('CourseGradesPage')
const CourseWorkPage = coursePage('CourseWorkPage')
const CourseAnnouncementsPage = coursePage('CourseAnnouncementsPage')
const CourseFollowUpPage = coursePage('CourseFollowUpPage')
const CourseCalendarPage = coursePage('CourseCalendarPage')
const CourseCoinsPage = coursePage('CourseCoinsPage')
const CourseMessagesPage = coursePage('CourseMessagesPage')
const CourseLeavesPage = coursePage('CourseLeavesPage')
const CourseSettingsPage = coursePage('CourseSettingsPage')
const CourseClosingPage = coursePage('CourseClosingPage')
const OldSubjectRedirect = coursePage('OldSubjectRedirect')
const ActaPage = lazy(() => import('../features/academic/ActaPage').then((m) => ({ default: m.ActaPage })))
const BoletinPage = lazy(() => import('../features/academic/BoletinPage').then((m) => ({ default: m.BoletinPage })))
const ActivitiesPage = lazy(() => import('../features/activities/ActivitiesPage').then((m) => ({ default: m.ActivitiesPage })))
const ActivityEditorPage = lazy(() => import('../features/activities/ActivityEditorPage').then((m) => ({ default: m.ActivityEditorPage })))
const PresentationPlayPage = lazy(() => import('../features/presentations/PresentationPlayPage').then((m) => ({ default: m.PresentationPlayPage })))
const PresentationsPage = lazy(() => import('../features/presentations/PresentationsPage').then((m) => ({ default: m.PresentationsPage })))
const PresentationEditorPage = lazy(() => import('../features/presentations/PresentationEditorPage').then((m) => ({ default: m.PresentationEditorPage })))
const PresentationHostPage = lazy(() => import('../features/presentations/PresentationHostPage').then((m) => ({ default: m.PresentationHostPage })))
const DesignPage = lazy(() => import('../features/design/DesignPage').then((m) => ({ default: m.DesignPage })))
const AdminLayout = lazy(() => import('../features/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })))
const SettingsPage = lazy(() => import('../features/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const QuizzesPage = lazy(() => import('../features/quizzes/QuizzesPage').then((m) => ({ default: m.QuizzesPage })))
const ReportsPage = lazy(() => import('../features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const SessionReportPage = lazy(() => import('../features/reports/SessionReportPage').then((m) => ({ default: m.SessionReportPage })))
const StudentTracePage = lazy(() => import('../features/reports/StudentTracePage').then((m) => ({ default: m.StudentTracePage })))
const ReportPrint = lazy(() => import('../features/reports/ReportPrint').then((m) => ({ default: m.ReportPrint })))
const SessionsPage = lazy(() => import('../features/sessions/SessionsPage').then((m) => ({ default: m.SessionsPage })))
const HostPage = lazy(() => import('../features/host/HostPage').then((m) => ({ default: m.HostPage })))
const QuizEditorPage = lazy(() => import('../features/editor/QuizEditorPage').then((m) => ({ default: m.QuizEditorPage })))
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <ConfirmProvider>
      <AuthProvider>
        <HashRouter>
          <UiSounds />
          <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/play/:pin" element={<PlayPage />} />
            <Route path="/aula" element={<StudentPortalPage />} />
            <Route path="/aula/:code" element={<StudentPortalPage />} />
            <Route path="/expo/:pin" element={<PresentationPlayPage />} />
            <Route path="/expo-host/:id" element={<PresentationHostPage />} />
            <Route path="/ayuda" element={<HelpPage />} />
            <Route path="/privacidad" element={<PrivacyPage />} />
            <Route path="/diseno" element={<DesignPage />} />
            <Route path="/admin/login" element={<LoginPage />} />
            <Route path="/host/:id" element={<HostPage />} />
            <Route path="/reporte/:id/imprimir" element={<ReportPrint />} />
            <Route path="/acta/:id" element={<ActaPage />} />
            <Route path="/boletin/:id" element={<BoletinPage />} />
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<CourseOverview />} />
              <Route path="curso/estudiantes" element={<CourseStudentsPage />} />
              <Route path="curso/asistencia" element={<CourseAttendancePage />} />
              <Route path="curso/calificaciones" element={<CourseGradesPage />} />
              <Route path="curso/tareas" element={<CourseWorkPage />} />
              <Route path="curso/licencias" element={<CourseLeavesPage />} />
              <Route path="curso/avisos" element={<CourseAnnouncementsPage />} />
              <Route path="curso/seguimiento" element={<CourseFollowUpPage />} />
              <Route path="curso/calendario" element={<CourseCalendarPage />} />
              <Route path="curso/monedas" element={<CourseCoinsPage />} />
              <Route path="curso/consultas" element={<CourseMessagesPage />} />
              <Route path="curso/ajustes" element={<CourseSettingsPage />} />
              <Route path="curso/cierre" element={<CourseClosingPage />} />
              <Route path="asignaturas" element={<AcademicPage />} />
              <Route path="asignaturas/:id" element={<OldSubjectRedirect />} />
              <Route path="estudiantes" element={<StudentsPage />} />
              <Route path="evaluaciones" element={<QuizzesPage />} />
              <Route path="evaluaciones/:id" element={<QuizEditorPage />} />
              <Route path="actividades" element={<ActivitiesPage />} />
              <Route path="actividades/:id" element={<ActivityEditorPage />} />
              <Route path="exposiciones" element={<PresentationsPage />} />
              <Route path="exposiciones/:id" element={<PresentationEditorPage />} />
              <Route path="sesiones" element={<SessionsPage />} />
              <Route path="reportes" element={<ReportsPage />} />
              <Route path="reportes/estudiante" element={<StudentTracePage />} />
              <Route path="reportes/:id" element={<SessionReportPage />} />
              <Route path="configuracion" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        </HashRouter>
      </AuthProvider>
      </ConfirmProvider>
    </ToastProvider>
    </QueryClientProvider>
  )
}

function PageLoader() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Loader2 className="size-10 animate-spin text-uap-green" aria-label="Cargando" />
    </div>
  )
}
