import {
  BarChart3,
  BookOpen,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardList,
  FileCheck2,
  FolderKanban,
  Gamepad2,
  LayoutDashboard,
  Presentation,
  Radio,
  Settings,
  SlidersHorizontal,
  Users,
  Contact,
  Megaphone,
  Activity,
  CalendarDays,
  Coins,
  MessagesSquare,
  Archive,
} from 'lucide-react'

export interface NavEntry {
  to: string
  label: string
  icon: typeof LayoutDashboard
  end?: boolean
  /** palabras extra para la búsqueda rápida (Ctrl+K) */
  keywords?: string
}
export interface NavGroup {
  title: string
  items: NavEntry[]
}

/**
 * Menú del panel: el curso es el centro (calificaciones), YaguarQuiz es la herramienta para evaluar,
 * y Gestión reúne lo que se usa de vez en cuando.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Curso',
    items: [
      { to: '/admin', label: 'Resumen', icon: LayoutDashboard, end: true, keywords: 'inicio panel indicadores riesgo' },
      { to: '/admin/curso/estudiantes', label: 'Estudiantes', icon: Users, keywords: 'lista inscritos excel' },
      { to: '/admin/curso/asistencia', label: 'Asistencia', icon: CalendarCheck2, keywords: 'tomar lista faltas clases' },
      { to: '/admin/curso/calificaciones', label: 'Calificaciones', icon: BookOpenCheck, keywords: 'notas libreta rubros parcial acta' },
      { to: '/admin/curso/seguimiento', label: 'Seguimiento', icon: Activity, keywords: 'riesgo alertas aprobar faltas pendientes' },
      { to: '/admin/curso/calendario', label: 'Calendario', icon: CalendarDays, keywords: 'fechas entregas examenes feriados google' },
      { to: '/admin/curso/tareas', label: 'Trabajos y tareas', icon: FolderKanban, keywords: 'tareas examenes entregas' },
      { to: '/admin/curso/licencias', label: 'Licencias', icon: FileCheck2, keywords: 'permisos justificacion' },
      { to: '/admin/curso/avisos', label: 'Avisos', icon: Megaphone, keywords: 'tablon anuncios comunicados whatsapp correo' },
      { to: '/admin/curso/consultas', label: 'Consultas', icon: MessagesSquare, keywords: 'chat mensajes preguntas estudiantes' },
      { to: '/admin/curso/ajustes', label: 'Ajustes del curso', icon: SlidersHorizontal, keywords: 'horario feriados temas aula codigo' },
      { to: '/admin/curso/cierre', label: 'Cierre de gestión', icon: Archive, keywords: 'fin semestre acta privacidad borrar datos limpieza' },
    ],
  },
  {
    title: 'Evaluar con YaguarQuiz',
    items: [
      { to: '/admin/curso/monedas', label: 'Monedas y premios', icon: Coins, keywords: 'gamificacion insignias canjes ranking londra' },
      { to: '/admin/evaluaciones', label: 'Evaluaciones', icon: ClipboardList, keywords: 'preguntas quiz examen' },
      { to: '/admin/actividades', label: 'Actividades', icon: Gamepad2, keywords: 'juegos sopa crucigrama' },
      { to: '/admin/exposiciones', label: 'Exposiciones', icon: Presentation, keywords: 'pares grupos' },
      { to: '/admin/sesiones', label: 'En vivo y sesiones', icon: Radio, keywords: 'pin proyector partida' },
    ],
  },
  {
    title: 'Gestión',
    items: [
      { to: '/admin/asignaturas', label: 'Asignaturas y períodos', icon: BookOpen, keywords: 'gestion semestre materias' },
      { to: '/admin/estudiantes', label: 'Directorio de estudiantes', icon: Contact, keywords: 'todos ru ci' },
      { to: '/admin/reportes', label: 'Reportes', icon: BarChart3, keywords: 'estadisticas resultados' },
      { to: '/admin/configuracion', label: 'Configuración', icon: Settings, keywords: 'correo sheets cuenta' },
    ],
  },
]

/** Barra inferior en el celular: lo que se usa en clase. */
export const MOBILE_TABS: NavEntry[] = [
  { to: '/admin', label: 'Resumen', icon: LayoutDashboard, end: true },
  { to: '/admin/curso/asistencia', label: 'Asistencia', icon: CalendarCheck2 },
  { to: '/admin/curso/calificaciones', label: 'Notas', icon: BookOpenCheck },
]

export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })))
